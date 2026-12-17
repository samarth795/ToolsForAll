/* ToolsForAll Batch 8 — media slice.
   Auto captions: Whisper-tiny on-device via transformers.js (pinned CDN,
   model fetched from Hugging Face Hub on first use, cached by the browser).
   Noise remover: genuine on-device spectral gating (STFT) — NOT RNNoise/AI.
   Reframer / status splitter / target-size compressor: ffmpeg.wasm
   (singleton loader copied from media.js). Nothing is uploaded anywhere;
   the only network traffic is pinned CDN libraries + the Whisper model. */
(function () {
  "use strict";
  var R = (typeof window !== "undefined" && window.TFA && window.TFA.register)
    ? window.TFA.register : function () { };

  /* ================= pure logic (exposed for headless tests) ================= */

  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  function fmtClock(sec) {
    if (sec == null || isNaN(sec) || !isFinite(sec)) return "—";
    sec = Math.max(0, sec);
    var m = Math.floor(sec / 60), s = sec - m * 60;
    var sTxt = (s < 10 ? "0" : "") + s.toFixed(1);
    if (m >= 60) {
      var hh = Math.floor(m / 60);
      return hh + ":" + (m % 60 < 10 ? "0" : "") + (m % 60) + ":" + sTxt;
    }
    return m + ":" + sTxt;
  }

  /* Seconds -> "HH:MM:SS,mmm" (SRT) or "HH:MM:SS.mmm" (VTT). */
  function fmtCaptionTime(sec, vtt) {
    sec = Math.max(0, Number(sec) || 0);
    var ms = Math.round((sec - Math.floor(sec)) * 1000);
    var total = Math.floor(sec);
    if (ms === 1000) { ms = 0; total += 1; }
    var hh = Math.floor(total / 3600), mm = Math.floor((total % 3600) / 60), ss = total % 60;
    function p(n, w) { var t = String(n); while (t.length < w) t = "0" + t; return t; }
    return p(hh, 2) + ":" + p(mm, 2) + ":" + p(ss, 2) + (vtt ? "." : ",") + p(ms, 3);
  }

  /* Normalise raw ASR chunks: [{timestamp:[start,end],text}] or
     [{start,end,text}] -> clean [{start,end,text}] with sane ends. */
  function normalizeChunks(raw, durationSec) {
    var out = [];
    (raw || []).forEach(function (c) {
      if (!c) return;
      var text = String(c.text == null ? "" : c.text).replace(/\s+/g, " ").trim();
      if (!text) return;
      var start, end;
      if (Array.isArray(c.timestamp)) { start = c.timestamp[0]; end = c.timestamp[1]; }
      else { start = c.start; end = c.end; }
      start = Math.max(0, Number(start) || 0);
      end = (end == null || isNaN(Number(end))) ? null : Number(end);
      out.push({ start: start, end: end, text: text });
    });
    out.sort(function (a, b) { return a.start - b.start; });
    for (var i = 0; i < out.length; i++) {
      var nextStart = i + 1 < out.length ? out[i + 1].start : null;
      if (out[i].end == null || out[i].end <= out[i].start) {
        out[i].end = nextStart != null && nextStart > out[i].start
          ? nextStart
          : out[i].start + Math.max(1, Math.min(6, out[i].text.length / 14));
      }
      if (durationSec && isFinite(durationSec)) {
        out[i].start = Math.min(out[i].start, Math.max(0, durationSec - 0.1));
        out[i].end = clamp(out[i].end, out[i].start + 0.1, Math.max(durationSec, out[i].start + 0.1));
      }
      if (out[i].end <= out[i].start) out[i].end = out[i].start + 0.5;
    }
    return out;
  }

  function chunksToSrt(chunks) {
    return (chunks || []).map(function (c, i) {
      return (i + 1) + "\n" + fmtCaptionTime(c.start, false) + " --> " +
        fmtCaptionTime(c.end, false) + "\n" + c.text + "\n";
    }).join("\n");
  }
  function chunksToVtt(chunks) {
    return "WEBVTT\n\n" + (chunks || []).map(function (c) {
      return fmtCaptionTime(c.start, true) + " --> " + fmtCaptionTime(c.end, true) +
        "\n" + c.text + "\n";
    }).join("\n");
  }
  function chunksToTxt(chunks) {
    return (chunks || []).map(function (c) { return c.text; }).join("\n") + "\n";
  }

  function parseCaptionTime(t) {
    var m = /(\d+):(\d{1,2}):(\d{1,2})[,.](\d{1,3})/.exec(String(t || ""));
    if (!m) {
      m = /(\d{1,2}):(\d{1,2})[,.](\d{1,3})/.exec(String(t || ""));
      if (!m) return null;
      return Number(m[1]) * 60 + Number(m[2]) + Number(m[3].padEnd(3, "0")) / 1000;
    }
    return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) +
      Number(m[4].padEnd(3, "0")) / 1000;
  }

  /* Parse (possibly user-edited) SRT/VTT text back into chunks. */
  function parseSrt(text) {
    var blocks = String(text || "").replace(/\r\n/g, "\n").split(/\n\s*\n/);
    var out = [];
    blocks.forEach(function (block) {
      var lines = block.split("\n").map(function (l) { return l.trim(); })
        .filter(function (l) { return l !== "" && l !== "WEBVTT"; });
      var timeIdx = -1;
      for (var i = 0; i < lines.length; i++) if (lines[i].indexOf("-->") >= 0) { timeIdx = i; break; }
      if (timeIdx < 0) return;
      var parts = lines[timeIdx].split("-->");
      var start = parseCaptionTime(parts[0]), end = parseCaptionTime(parts[1]);
      var caption = lines.slice(timeIdx + 1).join(" ").trim();
      if (start == null || !caption) return;
      out.push({ start: start, end: end, text: caption });
    });
    return normalizeChunks(out, null);
  }

  /* Split a pasted transcript into timed captions. Timing is ESTIMATED:
     each caption's share of the duration is proportional to its word count.
     This is not speech alignment — labelled as such in the UI. */
  function splitTranscript(text, durationSec, opts) {
    opts = opts || {};
    var maxChars = opts.maxChars || 84;      /* ~2 lines of 42 */
    var maxWords = opts.maxWords || 14;
    var clean = String(text || "").replace(/\s+/g, " ").trim();
    if (!clean) return [];
    var sentences = clean.match(/[^.!?…।]+[.!?…।]+["')\]]*\s*|[^.!?…।]+$/g) || [clean];
    var pieces = [];
    sentences.forEach(function (s) {
      s = s.trim();
      if (!s) return;
      var words = s.split(" ");
      var cur = "";
      words.forEach(function (w) {
        var next = cur ? cur + " " + w : w;
        if (cur && (next.length > maxChars || next.split(" ").length > maxWords)) {
          pieces.push(cur); cur = w;
        } else cur = next;
      });
      if (cur) pieces.push(cur);
    });
    var totalWords = pieces.reduce(function (n, p) { return n + p.split(" ").length; }, 0) || 1;
    var dur = durationSec && isFinite(durationSec) && durationSec > 0
      ? durationSec : Math.max(2, totalWords / 2.5); /* ~150 wpm guess */
    var t = 0;
    return pieces.map(function (p, i) {
      var share = (p.split(" ").length / totalWords) * dur;
      var start = t;
      var end = i === pieces.length - 1 ? dur : Math.min(dur, t + Math.max(0.8, share));
      t = end;
      return { start: start, end: Math.max(end, start + 0.4), text: p };
    });
  }

  /* Target-size compression plan. Sizes in MB = 10^6 bytes (what file
     managers / WhatsApp limits roughly mean); bitrates in kbit/s. */
  function planCompression(opts) {
    opts = opts || {};
    var duration = Number(opts.durationSec) || 0;
    var targetMB = Number(opts.targetMB) || 0;
    if (duration <= 0) throw new Error("Video duration is unknown yet.");
    if (targetMB <= 0) throw new Error("Enter a target size in MB.");
    var totalKbps = (targetMB * 8 * 1000) / duration; /* MB->Mbit->kbit / s */
    var cappedToSource = false;
    if (opts.sourceMB && Number(opts.sourceMB) > 0) {
      var sourceKbps = (Number(opts.sourceMB) * 8 * 1000) / duration;
      if (totalKbps > sourceKbps) { totalKbps = sourceKbps; cappedToSource = true; }
    }
    var audioKbps = opts.hasAudio === false ? 0 : 128;
    if (totalKbps < 320) audioKbps = opts.hasAudio === false ? 0 : 64;
    if (totalKbps < 160) audioKbps = opts.hasAudio === false ? 0 : 48;
    var videoKbps = Math.floor(totalKbps - audioKbps);
    var feasible = videoKbps >= 80;
    if (videoKbps < 80) videoKbps = 80; /* floor: below this x264 output is mush */
    /* Scale down when bitrate can't support the source resolution. */
    var srcW = Number(opts.sourceWidth) || 0, srcH = Number(opts.sourceHeight) || 0;
    var maxH = videoKbps < 350 ? 360 : videoKbps < 700 ? 480 :
      videoKbps < 1400 ? 720 : videoKbps < 2800 ? 1080 : 2160;
    var width = null, height = null;
    if (srcW > 0 && srcH > 0 && srcH > maxH) {
      height = maxH;
      width = Math.max(2, Math.round((srcW * maxH / srcH) / 2) * 2);
    } else if (srcW > 0 && srcH > 0) {
      width = Math.max(2, Math.round(srcW / 2) * 2);
      height = Math.max(2, Math.round(srcH / 2) * 2);
    }
    var estimatedMB = ((videoKbps + audioKbps) * duration) / 8000;
    return {
      durationSec: duration, targetMB: targetMB,
      totalKbps: Math.round(totalKbps), videoKbps: videoKbps, audioKbps: audioKbps,
      width: width, height: height, maxHeight: maxH,
      estimatedMB: estimatedMB, feasible: feasible, cappedToSource: cappedToSource,
      note: !feasible
        ? "Target is very small for this duration — even at the minimum usable bitrate the file will likely exceed it and look rough. Pick a larger target or trim the video."
        : cappedToSource
          ? "Target is bigger than the source file, so bitrate is capped at the source's own — the output should be about the same size, not larger."
          : ""
    };
  }

  /* WhatsApp-status style chunk plan. */
  function chunkPlan(durationSec, chunkSec) {
    var dur = Number(durationSec) || 0, len = Number(chunkSec) || 30;
    if (dur <= 0) throw new Error("Video duration is unknown yet.");
    if (len <= 0) throw new Error("Chunk length must be positive.");
    var parts = [];
    for (var start = 0, i = 0; start < dur - 0.05; start += len, i++) {
      var end = Math.min(dur, start + len);
      parts.push({ index: i, start: start, end: end, duration: end - start });
    }
    if (!parts.length) parts.push({ index: 0, start: 0, end: dur, duration: dur });
    return parts;
  }

  /* Reframe plan: target dims + ffmpeg filtergraph (pure, testable). */
  function reframePlan(opts) {
    opts = opts || {};
    var aspect = opts.aspect || "9:16";
    var style = opts.style || "blur"; /* "blur" | "crop" */
    var ratios = { "9:16": 9 / 16, "1:1": 1, "4:5": 4 / 5 };
    var ratio = ratios[aspect] || ratios["9:16"];
    var srcW = Number(opts.sourceWidth) || 0, srcH = Number(opts.sourceHeight) || 0;
    var longSide = srcW && srcH ? clamp(Math.max(srcW, srcH), 640, 1920) : 1280;
    var width, height;
    if (ratio <= 1) { height = longSide; width = longSide * ratio; }
    else { width = longSide; height = longSide / ratio; }
    width = Math.max(2, Math.round(width / 2) * 2);
    height = Math.max(2, Math.round(height / 2) * 2);
    var filter;
    if (style === "crop") {
      filter = "[0:v]scale=" + width + ":" + height +
        ":force_original_aspect_ratio=increase,crop=" + width + ":" + height +
        ",setsar=1[v]";
    } else {
      filter = "[0:v]split=2[bg][fg];" +
        "[bg]scale=" + width + ":" + height +
        ":force_original_aspect_ratio=increase,crop=" + width + ":" + height +
        ",boxblur=20:5,eq=brightness=-0.08[bg2];" +
        "[fg]scale=" + width + ":" + height +
        ":force_original_aspect_ratio=decrease[fg2];" +
        "[bg2][fg2]overlay=(W-w)/2:(H-h)/2,setsar=1[v]";
    }
    return { aspect: aspect, style: style, width: width, height: height, filter: filter };
  }

  /* Spectral-gating parameters from a 0–100 strength slider. */
  function spectralGateParams(strength) {
    var s = clamp((Number(strength) || 0) / 100, 0, 1);
    return {
      strength: Math.round(s * 100),
      frameSize: 2048, hopSize: 512,
      overSubtraction: 1.7 * Math.pow(s, 1.2),   /* alpha: how hard noise bins are pushed down */
      floorGain: 0.30 - 0.25 * s,                /* never fully mute a bin (avoids musical noise) */
      noisePercentile: 0.15 + 0.10 * s,          /* per-bin noise floor estimate */
      smoothing: 0.65,                           /* gain smoothing across frames */
      lowCutHz: s > 0 ? 65 : 0                  /* rumble/hum region pushed to floor */
    };
  }

  /* Iterative radix-2 FFT (in place, Float64 arrays). */
  function fft(re, im, invert) {
    var n = re.length, i, j, len, ang, wr, wi, ur, ui, vr, vi, tr, ti;
    for (i = 1, j = 0; i < n; i++) {
      var bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        tr = re[i]; re[i] = re[j]; re[j] = tr;
        ti = im[i]; im[i] = im[j]; im[j] = ti;
      }
    }
    for (len = 2; len <= n; len <<= 1) {
      ang = (invert ? 2 : -2) * Math.PI / len;
      wr = Math.cos(ang); wi = Math.sin(ang);
      for (i = 0; i < n; i += len) {
        ur = 1; ui = 0;
        for (j = 0; j < len / 2; j++) {
          var a = i + j, b = i + j + len / 2;
          vr = re[b] * ur - im[b] * ui;
          vi = re[b] * ur + im[b] * ui;
          re[b] = re[a] - vr; im[b] = im[a] - vi;
          re[a] += vr; im[a] += vi;
          tr = ur * wr - ui * wi; ui = ur * wi + ui * wr; ur = tr;
        }
      }
    }
    if (invert) for (i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }

  /* Genuine spectral gating on one channel.
     samples: Float32Array|Array, returns Float32Array same length.
     Noise magnitude per frequency bin is estimated as a low percentile of
     that bin's magnitude across the file (steady noise = fan/hiss/hum sits
     in every frame; speech doesn't), then each bin is attenuated by
     gain = clamp(1 - alpha * noiseMag / mag, floor, 1), smoothed over time. */
  function spectralGateChannel(samples, sampleRate, strength) {
    var params = spectralGateParams(strength);
    var input = samples instanceof Float32Array ? samples : Float32Array.from(samples || []);
    if (!input.length || params.overSubtraction === 0) return Float32Array.from(input);
    var N = params.frameSize, hop = params.hopSize, bins = N / 2 + 1;
    var win = new Float64Array(N);
    for (var i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
    /* Pad both ends so edges aren't windowed away. */
    var padded = new Float32Array(input.length + N * 2);
    padded.set(input, N);
    var frames = Math.max(1, Math.floor((padded.length - N) / hop) + 1);

    function frameMag(f, re, im) {
      var off = f * hop;
      for (var k = 0; k < N; k++) { re[k] = (padded[off + k] || 0) * win[k]; im[k] = 0; }
      fft(re, im, false);
      var mag = new Float64Array(bins);
      for (var b = 0; b < bins; b++) mag[b] = Math.hypot(re[b], im[b]);
      return mag;
    }
    /* Noise estimate from a sampled subset of frames (bounded memory). */
    var maxEstFrames = 600;
    var step = Math.max(1, Math.floor(frames / maxEstFrames));
    var estCount = Math.ceil(frames / step);
    var mags = new Array(bins);
    for (var b0 = 0; b0 < bins; b0++) mags[b0] = new Float64Array(estCount);
    var re = new Float64Array(N), im = new Float64Array(N);
    var e = 0;
    for (var f0 = 0; f0 < frames; f0 += step, e++) {
      var m0 = frameMag(f0, re, im);
      for (var b1 = 0; b1 < bins; b1++) mags[b1][e] = m0[b1];
    }
    var noise = new Float64Array(bins);
    var pctIdx = Math.floor(params.noisePercentile * Math.max(0, estCount - 1));
    for (var b2 = 0; b2 < bins; b2++) {
      var sorted = Array.prototype.slice.call(mags[b2].subarray(0, e)).sort(function (x, y) { return x - y; });
      noise[b2] = sorted.length ? sorted[Math.min(pctIdx, sorted.length - 1)] : 0;
    }
    mags = null;

    var out = new Float64Array(padded.length);
    var norm = new Float64Array(padded.length);
    var prevGain = new Float64Array(bins).fill(1);
    var binHz = (sampleRate || 48000) / N;
    for (var f = 0; f < frames; f++) {
      var off2 = f * hop, k2, b3;
      for (k2 = 0; k2 < N; k2++) { re[k2] = (padded[off2 + k2] || 0) * win[k2]; im[k2] = 0; }
      fft(re, im, false);
      var rawGain = new Float64Array(bins);
      for (b3 = 0; b3 < bins; b3++) {
        var mag = Math.hypot(re[b3], im[b3]);
        var gain = mag > 1e-12
          ? clamp(1 - params.overSubtraction * noise[b3] / mag, params.floorGain, 1)
          : params.floorGain;
        if (params.lowCutHz && b3 * binHz < params.lowCutHz)
          gain = Math.min(gain, params.floorGain);
        rawGain[b3] = gain;
      }
      for (b3 = 0; b3 < bins; b3++) {
        /* Smooth gains across neighbouring bins too: a voice harmonic's
           energy spreads over a few bins, and flooring only its neighbours
           thins the voice out. */
        var gPrev = rawGain[Math.max(0, b3 - 1)], gNext = rawGain[Math.min(bins - 1, b3 + 1)];
        var smoothGain = 0.25 * gPrev + 0.5 * rawGain[b3] + 0.25 * gNext;
        smoothGain = params.smoothing * prevGain[b3] + (1 - params.smoothing) * smoothGain;
        prevGain[b3] = smoothGain;
        re[b3] *= smoothGain; im[b3] *= smoothGain;
        if (b3 > 0 && b3 < N / 2) { re[N - b3] *= smoothGain; im[N - b3] *= smoothGain; }
      }
      fft(re, im, true);
      for (k2 = 0; k2 < N; k2++) {
        out[off2 + k2] += re[k2] * win[k2];
        norm[off2 + k2] += win[k2] * win[k2];
      }
    }
    var result = new Float32Array(input.length);
    for (var i2 = 0; i2 < input.length; i2++) {
      var idx = i2 + N;
      result[i2] = norm[idx] > 1e-8 ? clamp(out[idx] / norm[idx], -1, 1) : input[i2];
    }
    return result;
  }

  function rmsOf(samples) {
    if (!samples || !samples.length) return 0;
    var sum = 0, step = Math.max(1, Math.floor(samples.length / 500000));
    var n = 0;
    for (var i = 0; i < samples.length; i += step) { sum += samples[i] * samples[i]; n++; }
    return Math.sqrt(sum / Math.max(1, n));
  }

  /* 16-bit PCM WAV from per-channel Float32Arrays. */
  function encodeWavChannels(channels, sampleRate) {
    var ch = channels.length, len = ch ? channels[0].length : 0;
    var blockAlign = ch * 2, dataSize = len * blockAlign;
    var ab = new ArrayBuffer(44 + dataSize), v = new DataView(ab);
    function wstr(off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
    wstr(0, "RIFF"); v.setUint32(4, 36 + dataSize, true); wstr(8, "WAVE");
    wstr(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, ch, true); v.setUint32(24, sampleRate, true);
    v.setUint32(28, sampleRate * blockAlign, true); v.setUint16(32, blockAlign, true);
    v.setUint16(34, 16, true); wstr(36, "data"); v.setUint32(40, dataSize, true);
    var off = 44;
    for (var i = 0; i < len; i++) {
      for (var c = 0; c < ch; c++) {
        var s = clamp(channels[c][i] || 0, -1, 1);
        v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        off += 2;
      }
    }
    return new Blob([ab], { type: "audio/wav" });
  }

  /* Linear-interpolation resample (fallback path; primary path uses
     OfflineAudioContext which resamples properly). */
  function resampleLinear(samples, fromRate, toRate) {
    if (!samples || !samples.length || fromRate === toRate)
      return Float32Array.from(samples || []);
    var outLen = Math.max(1, Math.round(samples.length * toRate / fromRate));
    var out = new Float32Array(outLen);
    var ratio = fromRate / toRate;
    for (var i = 0; i < outLen; i++) {
      var pos = i * ratio, lo = Math.floor(pos), frac = pos - lo;
      var a = samples[Math.min(lo, samples.length - 1)];
      var b = samples[Math.min(lo + 1, samples.length - 1)];
      out[i] = a + (b - a) * frac;
    }
    return out;
  }

  var pure = {
    clamp: clamp, fmtClock: fmtClock, fmtCaptionTime: fmtCaptionTime,
    normalizeChunks: normalizeChunks, chunksToSrt: chunksToSrt,
    chunksToVtt: chunksToVtt, chunksToTxt: chunksToTxt,
    parseSrt: parseSrt, parseCaptionTime: parseCaptionTime,
    splitTranscript: splitTranscript, planCompression: planCompression,
    chunkPlan: chunkPlan, reframePlan: reframePlan,
    spectralGateParams: spectralGateParams,
    spectralGateChannel: spectralGateChannel, rmsOf: rmsOf,
    encodeWavChannels: encodeWavChannels, resampleLinear: resampleLinear
  };
  if (typeof window !== "undefined") window.TFABatch8Media = pure;
  if (typeof globalThis !== "undefined") globalThis.TFABatch8Media = pure;

  /* ================= shared browser helpers ================= */

  function progressBox(h) {
    var wrap = h.el("div");
    wrap.hidden = true;
    var outer = h.el("div");
    outer.style.cssText = "height:10px;background:rgba(128,140,160,.25);border-radius:6px;overflow:hidden;margin:8px 0 4px";
    var bar = h.el("div");
    bar.style.cssText = "height:100%;width:0%;background:#2563eb;transition:width .2s";
    outer.appendChild(bar);
    var txt = h.el("div", "hint", "");
    wrap.append(outer, txt);
    return {
      wrap: wrap,
      show: function (text) { wrap.hidden = false; bar.style.width = "0%"; txt.textContent = text || ""; },
      set: function (pct, text) {
        wrap.hidden = false;
        if (pct != null) bar.style.width = clamp(pct, 0, 100) + "%";
        if (text != null) txt.textContent = text;
      },
      hide: function () { wrap.hidden = true; }
    };
  }

  /* ---- ffmpeg.wasm singleton (pattern copied from media.js) ---- */
  var ffmpegPromise = null, ffmpegBusy = false, progressCb = null;

  function loadFFmpeg(h, onStatus) {
    if (ffmpegPromise) return ffmpegPromise;
    ffmpegPromise = (async function () {
      if (onStatus) onStatus("Downloading the video engine (~32 MB, first time only — cached after)…");
      await h.loadScript(h.CDN.ffmpeg);
      await h.loadScript(h.CDN.ffmpegUtil);
      if (typeof FFmpegWASM === "undefined" || typeof FFmpegUtil === "undefined")
        throw new Error("The video engine failed to load. Check your connection and retry.");
      var ff = new FFmpegWASM.FFmpeg();
      ff.on("progress", function (e) {
        if (progressCb && e && typeof e.progress === "number") progressCb(clamp(e.progress, 0, 1));
      });
      var base = "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd";
      await ff.load({
        coreURL: await FFmpegUtil.toBlobURL(base + "/ffmpeg-core.js", "text/javascript"),
        wasmURL: await FFmpegUtil.toBlobURL(base + "/ffmpeg-core.wasm", "application/wasm")
      });
      return ff;
    })();
    ffmpegPromise.catch(function () { ffmpegPromise = null; }); /* allow retry */
    return ffmpegPromise;
  }

  /* Run a job with the input file written into ffmpeg's FS.
     job(ff, inName, setProgress) -> result. Cleans up named outputs. */
  async function withFFmpeg(h, file, prog, outputNames, job) {
    if (ffmpegBusy) throw new Error("Another conversion is already running — wait for it to finish.");
    ffmpegBusy = true;
    var extMatch = /\.([a-z0-9]{1,5})$/i.exec(file.name || "");
    var inName = "input." + (extMatch ? extMatch[1].toLowerCase() : "mp4");
    var ff = null;
    try {
      prog.show("Preparing…");
      ff = await loadFFmpeg(h, function (t) { prog.set(2, t); });
      prog.set(3, "Reading file…");
      await ff.writeFile(inName, await FFmpegUtil.fetchFile(file));
      var result = await job(ff, inName, function (frac, label) {
        prog.set(3 + clamp(frac, 0, 1) * 96,
          (label || "Processing…") + " " + Math.round(clamp(frac, 0, 1) * 100) + "%");
      });
      prog.set(100, "Done.");
      return result;
    } catch (e) {
      if (e && /already running|Processing failed|too small|duration/i.test(e.message || "")) throw e;
      throw new Error("Video engine error: " + ((e && e.message) || e) +
        " — first use needs internet to download the ~32 MB engine; very large files can also run out of browser memory.");
    } finally {
      progressCb = null;
      ffmpegBusy = false;
      if (ff) {
        try { await ff.deleteFile(inName); } catch (e) { /* ignore */ }
        for (var i = 0; i < (outputNames || []).length; i++) {
          try { await ff.deleteFile(outputNames[i]); } catch (e) { /* ignore */ }
        }
      }
    }
  }

  async function execChecked(ff, args, failHint) {
    var code = await ff.exec(["-y"].concat(args));
    if (code !== 0)
      throw new Error("Processing failed. " + (failHint ||
        "The file may be corrupt, in an unsupported format, or too large for browser memory (best under ~200 MB)."));
  }

  var FFMPEG_NOTE = "First use downloads a ~32 MB processing engine (cached after that). " +
    "Works best with files under ~200 MB; long or high-resolution videos can be slow, especially on phones. " +
    "Your file is processed in this browser — nothing is uploaded.";

  /* Video picker with preview + duration/resolution (media.js pattern). */
  function videoPicker(root, h, label, onLoad) {
    var state = { file: null, url: null, duration: null, width: 0, height: 0 };
    var info = h.resultBox();
    var preview = h.el("video");
    preview.controls = true;
    preview.playsInline = true;
    preview.style.cssText = "width:100%;max-height:320px;display:block";
    preview.hidden = true;
    state.previewEl = preview;
    state.require = function () {
      if (!state.file) throw new Error("Choose a video file first.");
      return state;
    };
    state.requireDuration = function () {
      state.require();
      if (!state.duration || !isFinite(state.duration))
        throw new Error("Couldn't read this video's duration in your browser (unsupported format for preview?). " +
          "Try an MP4/WebM/MOV file, or convert it first — this tool needs the duration to plan.");
      return state;
    };
    var drop = h.fileDrop({
      label: label || "Drop a video here or click to choose",
      accept: "video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v,.wmv,.flv,.3gp",
      onFiles: function (files) {
        var f = files[0];
        if (state.url) URL.revokeObjectURL(state.url);
        state.file = f; state.duration = null; state.width = 0; state.height = 0;
        state.url = URL.createObjectURL(f);
        if (f.size > 200 * 1048576)
          h.toast("Large file (" + h.fmtBytes(f.size) + ") — browser processing may be slow or run out of memory. Under ~200 MB works best.");
        h.show(info, h.statsRow([["File", f.name], ["Size", h.fmtBytes(f.size)]]));
        preview.src = state.url;
        preview.hidden = false;
        preview.onloadedmetadata = function () {
          if (isFinite(preview.duration) && preview.duration > 0) {
            state.duration = preview.duration;
            state.width = preview.videoWidth || 0;
            state.height = preview.videoHeight || 0;
            h.show(info, h.statsRow([
              ["File", f.name], ["Size", h.fmtBytes(f.size)],
              ["Duration", fmtClock(preview.duration)],
              ["Resolution", state.width + " × " + state.height]
            ]));
          }
          if (onLoad) onLoad(state);
        };
        preview.onerror = function () {
          info.appendChild(h.note("Preview unavailable for this format in your browser — processing below may still work, but tools that need the duration may not."));
          if (onLoad) onLoad(state);
        };
        if (onLoad) onLoad(state);
      }
    });
    root.append(drop, info, preview);
    return state;
  }

  /* Decode any audio (or audio track a browser can read) to an AudioBuffer. */
  async function decodeToBuffer(arrayBuffer) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error("Your browser does not support WebAudio. Try Chrome, Edge, Firefox or Safari 14.1+.");
    var ctx = new AC();
    try {
      return await ctx.decodeAudioData(arrayBuffer);
    } finally {
      if (ctx.close) ctx.close().catch(function () { });
    }
  }

  function tick() { return new Promise(function (r) { setTimeout(r, 10); }); }

  /* ================= 1. auto-captions-generator ================= */

  var TRANSFORMERS_CDN = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1";
  var transcriberCache = {}; /* modelId -> Promise<pipeline> */

  function loadTranscriber(modelId, onProgress) {
    if (transcriberCache[modelId]) return transcriberCache[modelId];
    var p = (async function () {
      var mod;
      try {
        mod = await import(TRANSFORMERS_CDN);
      } catch (e) {
        throw new Error("Could not download the speech-recognition library. " +
          "Check your internet connection and press Generate again to retry.");
      }
      if (!mod || typeof mod.pipeline !== "function")
        throw new Error("The speech-recognition library loaded in an unexpected shape. Press Generate to retry, or try Chrome/Edge.");
      try {
        return await mod.pipeline("automatic-speech-recognition", modelId, {
          progress_callback: function (info) {
            if (!onProgress || !info) return;
            if (info.status === "progress" && typeof info.progress === "number")
              onProgress(info.progress / 100,
                "Downloading speech model (~40 MB, first time only — cached after)… " +
                Math.round(info.progress) + "%" + (info.file ? " (" + info.file + ")" : ""));
            else if (info.status === "ready")
              onProgress(1, "Model ready.");
            else if (info.status === "initiate" || info.status === "download")
              onProgress(null, "Downloading speech model (~40 MB, first time only — cached after)…");
          }
        });
      } catch (e) {
        throw new Error("The speech model failed to load (" + ((e && e.message) || e) + "). " +
          "This usually means the ~40 MB download was interrupted or the browser ran low on memory. " +
          "Check your connection and press Generate again to retry — completed parts stay cached.");
      }
    })();
    p.catch(function () { delete transcriberCache[modelId]; }); /* allow retry */
    transcriberCache[modelId] = p;
    return p;
  }

  /* AudioBuffer -> 16 kHz mono Float32Array (what Whisper expects). */
  async function bufferTo16kMono(buffer) {
    var len = Math.max(1, Math.ceil(buffer.duration * 16000));
    try {
      var oc = new OfflineAudioContext(1, len, 16000);
      var src = oc.createBufferSource();
      src.buffer = buffer;
      src.connect(oc.destination); /* offline context down-mixes to mono */
      src.start(0);
      var rendered = await oc.startRendering();
      return rendered.getChannelData(0);
    } catch (e) {
      /* Fallback: manual down-mix + linear resample. */
      var ch = buffer.numberOfChannels, n = buffer.length;
      var mono = new Float32Array(n);
      for (var c = 0; c < ch; c++) {
        var d = buffer.getChannelData(c);
        for (var i = 0; i < n; i++) mono[i] += d[i] / ch;
      }
      return resampleLinear(mono, buffer.sampleRate, 16000);
    }
  }

  R("auto-captions-generator", function (root, h) {
    var state = { file: null, url: null, duration: null };
    var info = h.resultBox();
    var preview = h.el("video");
    preview.controls = true; preview.playsInline = true;
    preview.style.cssText = "width:100%;max-height:300px;display:block";
    preview.hidden = true;

    var langSel = h.select([
      ["en", "English (best quality — whisper-tiny.en)"],
      ["hi", "Hindi (multilingual whisper-tiny — expect mistakes)"],
      ["auto", "Auto-detect / other language (multilingual whisper-tiny)"]
    ], "en");

    var prog = progressBox(h);
    var chunks = [];
    var listBox = h.resultBox();
    var editBox = h.textarea("Generated captions (SRT) will appear here — you can edit the text and timings before downloading.", 12);
    editBox.hidden = true;
    var editLabel = h.el("div", "hint", "Edit captions (SRT format — keep the timing lines):");
    editLabel.hidden = true;

    function showChunks(newChunks, sourceNote) {
      chunks = newChunks;
      if (!chunks.length) {
        h.show(listBox, "<p class='note'>No speech was recognised. Try clearer audio, the right language, or paste a transcript below.</p>");
        editBox.hidden = true; editLabel.hidden = true;
        return;
      }
      var rows = chunks.map(function (c) {
        return "<div style='display:flex;gap:10px;padding:4px 0;border-bottom:1px solid rgba(128,140,160,.2)'>" +
          "<span style='flex:0 0 auto;font-variant-numeric:tabular-nums;opacity:.75'>" +
          h.esc(fmtClock(c.start)) + " → " + h.esc(fmtClock(c.end)) + "</span>" +
          "<span>" + h.esc(c.text) + "</span></div>";
      }).join("");
      h.show(listBox,
        (sourceNote ? "<p class='note'>" + h.esc(sourceNote) + "</p>" : "") +
        "<div style='max-height:320px;overflow:auto'>" + rows + "</div>");
      editBox.value = chunksToSrt(chunks);
      editBox.hidden = false; editLabel.hidden = false;
    }

    function editedChunks() {
      var parsed = parseSrt(editBox.value);
      if (parsed.length) return parsed;
      if (chunks.length) return chunks;
      throw new Error("No captions yet — generate them first, or paste a transcript below.");
    }

    var drop = h.fileDrop({
      label: "Drop an audio or video file here or click to choose",
      accept: "audio/*,video/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.webm,.mp4,.mov,.mkv,.m4v",
      onFiles: function (files) {
        var f = files[0];
        if (state.url) URL.revokeObjectURL(state.url);
        state.file = f; state.duration = null;
        state.url = URL.createObjectURL(f);
        durInput.value = "";
        h.show(info, h.statsRow([["File", f.name], ["Size", h.fmtBytes(f.size)]]));
        preview.src = state.url;
        preview.hidden = false;
        preview.onloadedmetadata = function () {
          if (isFinite(preview.duration) && preview.duration > 0) {
            state.duration = preview.duration;
            durInput.value = Math.round(preview.duration);
            h.show(info, h.statsRow([
              ["File", f.name], ["Size", h.fmtBytes(f.size)],
              ["Duration", fmtClock(preview.duration)]
            ]));
            if (preview.duration > 600)
              info.appendChild(h.note("Long file: on-device transcription is slow (often slower than real time on phones). Clips under ~10 minutes work best; 30 minutes is the hard limit here."));
          }
        };
        preview.onerror = function () { preview.hidden = true; };
      }
    });

    async function extractAudio16k(file) {
      /* Fast path: browser decodes the file (audio, and some MP4/WebM). */
      try {
        prog.set(5, "Decoding audio…");
        var buffer = await decodeToBuffer(await file.arrayBuffer());
        if (buffer.duration > 1800)
          throw new Error("This file is " + fmtClock(buffer.duration) + " long — the on-device limit here is 30 minutes. Trim it into parts and caption each part.");
        state.duration = buffer.duration;
        return { audio: await bufferTo16kMono(buffer), duration: buffer.duration };
      } catch (e) {
        if (e && /30 minutes/.test(e.message || "")) throw e;
        /* Fallback: ffmpeg.wasm extracts a 16 kHz mono WAV (most videos). */
        prog.set(8, "Browser can't decode this directly — extracting audio with the video engine…");
        var wavBlob = await withFFmpeg(h, file, prog, ["audio.wav"], async function (ff, inName, setP) {
          progressCb = function (p) { setP(p * 0.9, "Extracting audio…"); };
          await execChecked(ff,
            ["-i", inName, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", "audio.wav"],
            "The file may have no audio track, or be too large for browser memory (best under ~200 MB).");
          progressCb = null;
          var data = await ff.readFile("audio.wav");
          return new Blob([data], { type: "audio/wav" });
        });
        var wavBuffer = await decodeToBuffer(await wavBlob.arrayBuffer());
        if (wavBuffer.duration > 1800)
          throw new Error("This file is " + fmtClock(wavBuffer.duration) + " long — the on-device limit here is 30 minutes. Trim it into parts and caption each part.");
        state.duration = wavBuffer.duration;
        return { audio: await bufferTo16kMono(wavBuffer), duration: wavBuffer.duration };
      }
    }

    var genBtn = h.btn("🎙 Generate captions", async function () {
      if (!state.file) throw new Error("Choose an audio or video file first.");
      var lang = langSel.value;
      var modelId = lang === "en" ? "Xenova/whisper-tiny.en" : "Xenova/whisper-tiny";
      var restore = h.busy(genBtn, "Generating…");
      prog.show("Preparing…");
      try {
        var extracted = await extractAudio16k(state.file);
        var transcriber = await loadTranscriber(modelId, function (frac, label) {
          prog.set(frac == null ? 15 : 10 + frac * 35, label);
        });
        prog.set(48, "Transcribing on your device… (longer audio takes longer; keep this tab open)");
        await tick();
        var opts = { return_timestamps: true, chunk_length_s: 30, stride_length_s: 5 };
        if (lang === "hi") { opts.language = "hindi"; opts.task = "transcribe"; }
        else if (lang === "auto") { opts.task = "transcribe"; }
        var output;
        try {
          output = await transcriber(extracted.audio, opts);
        } catch (e) {
          throw new Error("Transcription failed (" + ((e && e.message) || e) + "). " +
            "Try a shorter clip, close other heavy tabs, or press Generate again to retry.");
        }
        var raw = output && output.chunks && output.chunks.length
          ? output.chunks
          : [{ timestamp: [0, extracted.duration], text: (output && output.text) || "" }];
        var result = normalizeChunks(raw, extracted.duration);
        prog.set(100, "Done — " + result.length + " caption" + (result.length === 1 ? "" : "s") + ".");
        showChunks(result, lang === "hi"
          ? "Hindi with the tiny model is rough — please proofread and edit below before using."
          : "");
        if (result.length) h.toast("Captions ready — edit below, then download SRT/VTT/TXT.");
      } finally { restore(); }
    });

    var base = function () {
      return state.file ? h.baseName(state.file.name) : "captions";
    };
    var dlRow = h.actions(
      genBtn,
      h.btn("⬇ SRT", function () {
        h.downloadText(chunksToSrt(editedChunks()), base() + ".srt", "text/plain;charset=utf-8");
      }, "ghost"),
      h.btn("⬇ VTT", function () {
        h.downloadText(chunksToVtt(editedChunks()), base() + ".vtt", "text/vtt;charset=utf-8");
      }, "ghost"),
      h.btn("⬇ TXT", function () {
        h.downloadText(chunksToTxt(editedChunks()), base() + ".txt", "text/plain;charset=utf-8");
      }, "ghost"),
      h.copyBtn(function () { return chunksToTxt(editedChunks()); }, "Copy transcript")
    );

    /* Paste-transcript fallback: estimated timing, no model needed. */
    var pasteBox = h.textarea("Already have the transcript? Paste it here and we'll split it into timed captions…", 6);
    var durInput = h.input("number", "", "e.g. 60");
    durInput.min = 1; durInput.step = 1;
    var pasteBtn = h.btn("Split transcript into timed captions", function () {
      var text = pasteBox.value.trim();
      if (!text) throw new Error("Paste a transcript first.");
      var dur = parseFloat(durInput.value);
      if (!(dur > 0)) dur = state.duration || 0;
      var result = splitTranscript(text, dur > 0 ? dur : null);
      if (!result.length) throw new Error("Couldn't split that transcript — paste plain text and retry.");
      showChunks(result,
        "Timing here is estimated from word count (even speaking pace assumed) — it is not aligned to the actual speech. Edit the timings below if needed.");
      h.toast("Timed captions created from your transcript.");
    }, "ghost");

    root.append(drop, info, preview,
      h.field("Spoken language", langSel,
        "English uses the English-only tiny model (best). Hindi/other uses the multilingual tiny model — noticeably weaker, especially for Hindi; always proofread."),
      h.note("Runs 100% on your device with OpenAI's Whisper-tiny — your audio/video is never uploaded. " +
        "First use downloads the ~40 MB model (plus the library) and caches it in your browser; after that it can work offline. " +
        "Best under ~10 minutes; hard limit 30 minutes. Clear speech works far better than noisy/music-heavy audio."),
      prog.wrap, dlRow, listBox, editLabel, editBox,
      h.el("h3", null, "No model? Paste a transcript instead"),
      h.field("Transcript text", pasteBox),
      h.row(h.field("Video/audio length (seconds)", durInput), h.field("", pasteBtn)),
      h.note("The paste option needs no download: it splits your text into caption-sized pieces and spreads them across the duration by word count."));
  });

  /* ================= 2. audio-noise-remover ================= */

  R("audio-noise-remover", function (root, h) {
    var state = { file: null, buffer: null, url: null };
    var info = h.resultBox();
    var before = h.el("audio"); before.controls = true; before.style.width = "100%"; before.hidden = true;
    var after = h.el("audio"); after.controls = true; after.style.width = "100%"; after.hidden = true;
    var afterLabel = h.el("div", "hint", "After (cleaned):"); afterLabel.hidden = true;
    var beforeLabel = h.el("div", "hint", "Before (original):"); beforeLabel.hidden = true;
    var result = h.resultBox();
    var cleanedBlob = null, cleanedUrl = null;

    var strength = h.range(0, 100, 60, 1);
    var strengthLabel = h.el("div", "hint", "");
    function syncStrength() {
      var v = Number(strength.value);
      strengthLabel.textContent = "Strength: " + v + "% — " +
        (v < 35 ? "gentle (keeps voice natural, removes less noise)"
          : v < 75 ? "balanced (good default for fan/hiss/hum)"
            : "strong (most noise gone, voice may sound watery/thin)");
    }
    strength.addEventListener("input", syncStrength);
    syncStrength();

    var drop = h.fileDrop({
      label: "Drop an audio file here or click to choose (MP3, WAV, OGG, M4A…)",
      accept: "audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.webm",
      onFiles: async function (files) {
        var f = files[0];
        var buffer;
        try {
          buffer = await decodeToBuffer(await f.arrayBuffer());
        } catch (e) {
          throw new Error("Your browser could not decode \"" + f.name + "\". MP3, WAV, OGG, M4A/AAC and FLAC usually work.");
        }
        if (buffer.duration > 900)
          throw new Error("This file is " + fmtClock(buffer.duration) + " long — the limit here is 15 minutes (browser memory). Trim it into parts first.");
        if (state.url) URL.revokeObjectURL(state.url);
        state.file = f; state.buffer = buffer;
        state.url = URL.createObjectURL(f);
        cleanedBlob = null;
        after.hidden = true; afterLabel.hidden = true; result.hidden = true;
        h.show(info, h.statsRow([
          ["File", f.name], ["Size", h.fmtBytes(f.size)],
          ["Duration", fmtClock(buffer.duration)],
          ["Channels", buffer.numberOfChannels === 1 ? "Mono" : buffer.numberOfChannels === 2 ? "Stereo" : String(buffer.numberOfChannels)]
        ]));
        before.src = state.url;
        before.hidden = false; beforeLabel.hidden = false;
      }
    });

    var prog = progressBox(h);
    var runBtn = h.btn("🧹 Remove noise", async function () {
      if (!state.buffer) throw new Error("Choose an audio file first.");
      var restore = h.busy(runBtn, "Cleaning…");
      prog.show("Analysing noise…");
      try {
        await tick();
        var buffer = state.buffer;
        var channels = [], rmsBefore = 0, rmsAfter = 0;
        for (var c = 0; c < buffer.numberOfChannels; c++) {
          prog.set(10 + (c / buffer.numberOfChannels) * 80,
            "Cleaning channel " + (c + 1) + " of " + buffer.numberOfChannels + "…");
          await tick();
          var data = buffer.getChannelData(c);
          rmsBefore += rmsOf(data);
          var cleaned = spectralGateChannel(data, buffer.sampleRate, Number(strength.value));
          rmsAfter += rmsOf(cleaned);
          channels.push(cleaned);
        }
        /* Gentle loudness restore if cleaning made it much quieter. */
        if (rmsAfter > 0 && rmsBefore > 0) {
          var ratio = rmsBefore / rmsAfter;
          if (ratio > 1.15) {
            var gain = Math.min(ratio, 1.6);
            channels.forEach(function (chData) {
              for (var i = 0; i < chData.length; i++)
                chData[i] = clamp(chData[i] * gain, -1, 1);
            });
          }
        }
        cleanedBlob = encodeWavChannels(channels, buffer.sampleRate);
        if (cleanedUrl) URL.revokeObjectURL(cleanedUrl);
        cleanedUrl = URL.createObjectURL(cleanedBlob);
        after.src = cleanedUrl;
        after.hidden = false; afterLabel.hidden = false;
        var dropPct = rmsBefore > 0
          ? Math.max(0, Math.round((1 - rmsAfter / rmsBefore) * 100)) : 0;
        h.show(result, h.statsRow([
          ["Strength", strength.value + "%"],
          ["Overall level change", "−" + dropPct + "% RMS"],
          ["Cleaned WAV", h.fmtBytes(cleanedBlob.size)]
        ]));
        prog.set(100, "Done — compare Before/After, adjust strength and re-run if needed.");
      } finally { restore(); }
    });

    var dlBtn = h.btn("⬇ Download cleaned WAV", function () {
      if (!cleanedBlob) throw new Error("Press “Remove noise” first, then download.");
      h.download(cleanedBlob, h.baseName(state.file.name) + "-cleaned.wav");
      h.toast("Cleaned WAV downloaded.");
    }, "ghost");

    root.append(drop, info, beforeLabel, before,
      h.field("Noise reduction strength", strength), strengthLabel,
      h.actions(runBtn, dlBtn), prog.wrap, afterLabel, after, result,
      h.note("How it works (honestly): on-device spectral gating — it measures the steady background noise " +
        "(fan, hiss, hum, AC) in each frequency band and pushes those bands down when they're mostly noise. " +
        "It is not AI/RNNoise voice isolation: it works best on constant noise behind speech, won't remove other " +
        "people talking, music or sudden sounds, and very high strength can make voices sound watery. " +
        "Limit 15 minutes. Processed in your browser — nothing is uploaded."));
  });

  /* ================= 3. reels-reframer-status-splitter ================= */

  R("reels-reframer-status-splitter", function (root, h) {
    var state = videoPicker(root, h, "Drop a video here or click to choose (MP4, MOV, MKV, WebM…)");

    var modeSel = h.select([
      ["reframe", "Reframe for Reels / Shorts / feed (9:16, 1:1, 4:5)"],
      ["split", "Split for WhatsApp Status (30s / 60s parts)"]
    ], "reframe");
    var aspectSel = h.select([
      ["9:16", "9:16 — Reels / Shorts / Status (vertical)"],
      ["1:1", "1:1 — square feed post"],
      ["4:5", "4:5 — portrait feed post"]
    ], "9:16");
    var styleSel = h.select([
      ["blur", "Blurred fill (whole video visible, blurred bars)"],
      ["crop", "Center crop (fills frame, edges cut off)"]
    ], "blur");
    var chunkSel = h.select([
      ["30", "30-second parts (classic WhatsApp Status)"],
      ["60", "60-second parts"]
    ], "30");

    var reframeFields = h.el("div");
    reframeFields.append(h.row(h.field("Shape", aspectSel), h.field("Fill style", styleSel)));
    var splitFields = h.el("div");
    var splitInfo = h.el("div", "hint", "Choose a video to see how many parts you'll get.");
    splitFields.append(h.field("Part length", chunkSel), splitInfo);
    splitFields.hidden = true;

    function syncMode() {
      var split = modeSel.value === "split";
      reframeFields.hidden = split;
      splitFields.hidden = !split;
      runBtn.textContent = split ? "✂ Split & download ZIP" : "📱 Reframe & download MP4";
      if (split) syncSplitInfo();
    }
    function syncSplitInfo() {
      if (!state.duration) {
        splitInfo.textContent = "Choose a video to see how many parts you'll get.";
        return;
      }
      var parts = chunkPlan(state.duration, Number(chunkSel.value));
      splitInfo.textContent = fmtClock(state.duration) + " video → " + parts.length +
        " part" + (parts.length === 1 ? "" : "s") + " of up to " + chunkSel.value +
        "s (last part " + parts[parts.length - 1].duration.toFixed(1) + "s). " +
        "Parts are re-encoded for exact cuts, so this takes a while on long videos.";
    }
    modeSel.addEventListener("change", syncMode);
    chunkSel.addEventListener("change", syncSplitInfo);
    /* videoPicker's onLoad isn't wired here; poll duration once metadata lands. */
    var origPreview = state.previewEl;
    origPreview.addEventListener("loadedmetadata", syncSplitInfo);

    var prog = progressBox(h);
    var runBtn = h.btn("📱 Reframe & download MP4", async function () {
      var st = state.require();
      var restore = h.busy(runBtn, "Working…");
      try {
        if (modeSel.value === "reframe") {
          var plan = reframePlan({
            aspect: aspectSel.value, style: styleSel.value,
            sourceWidth: st.width, sourceHeight: st.height
          });
          var blob = await withFFmpeg(h, st.file, prog, ["output.mp4"], async function (ff, inName, setP) {
            progressCb = function (p) { setP(p, "Reframing to " + plan.width + "×" + plan.height + "…"); };
            await execChecked(ff, [
              "-i", inName,
              "-filter_complex", plan.filter,
              "-map", "[v]", "-map", "0:a?",
              "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23",
              "-c:a", "aac", "-b:a", "160k",
              "-movflags", "+faststart", "output.mp4"
            ]);
            progressCb = null;
            var data = await ff.readFile("output.mp4");
            return new Blob([data], { type: "video/mp4" });
          });
          h.download(blob, h.baseName(st.file.name) + "-" +
            aspectSel.value.replace(":", "x") + ".mp4");
          h.toast("Reframed video downloaded (" + plan.width + "×" + plan.height + ").");
        } else {
          st = state.requireDuration();
          var chunkSec = Number(chunkSel.value);
          var parts = chunkPlan(st.duration, chunkSec);
          if (parts.length > 60)
            throw new Error("That would make " + parts.length + " parts — the limit here is 60 parts " +
              "(about " + Math.round(60 * chunkSec / 60) + " minutes at " + chunkSec + "s each). Trim the video first.");
          await h.loadScript(h.CDN.jszip);
          if (typeof JSZip === "undefined")
            throw new Error("Could not load the ZIP library. Check your connection and retry.");
          var partNames = parts.map(function (p) {
            return "part" + String(p.index + 1).padStart(2, "0") + ".mp4";
          });
          var zipBlob = await withFFmpeg(h, st.file, prog, partNames, async function (ff, inName, setP) {
            var zip = new JSZip();
            for (var i = 0; i < parts.length; i++) {
              var part = parts[i];
              progressCb = (function (idx) {
                return function (p) {
                  setP((idx + p) / parts.length,
                    "Making part " + (idx + 1) + " of " + parts.length + "…");
                };
              })(i);
              await execChecked(ff, [
                "-ss", String(part.start), "-i", inName, "-t", String(part.duration),
                "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23",
                "-c:a", "aac", "-b:a", "160k",
                "-movflags", "+faststart", partNames[i]
              ], "Part " + (i + 1) + " failed — the file may be corrupt/unsupported or too large for browser memory (best under ~200 MB).");
              var data = await ff.readFile(partNames[i]);
              zip.file(h.baseName(st.file.name) + "-status-" + partNames[i], data);
              try { await ff.deleteFile(partNames[i]); } catch (e) { /* ignore */ }
            }
            progressCb = null;
            setP(0.98, "Zipping " + parts.length + " parts…");
            return zip.generateAsync({ type: "blob" });
          });
          h.download(zipBlob, h.baseName(st.file.name) + "-status-parts.zip");
          h.toast(parts.length + " status parts downloaded as a ZIP — upload them in order.");
        }
      } finally { restore(); prog.hide(); }
    });

    root.append(
      h.field("What do you want to do?", modeSel),
      reframeFields, splitFields,
      h.actions(runBtn), prog.wrap,
      h.note("Reframe: blurred fill keeps the whole video visible with blurred bars (the usual Reels look); " +
        "center crop fills the frame and cuts the sides/top. Output is MP4 (H.264 + AAC), sized from your source " +
        "up to 1080×1920. Split: exact-length re-encoded parts in one ZIP, ready to post to WhatsApp Status in order. " +
        FFMPEG_NOTE));
    syncMode();
  });

  /* ================= 4. video-compressor-target-size ================= */

  R("video-compressor-target-size", function (root, h) {
    var planBox = h.resultBox();
    var state = videoPicker(root, h, "Drop a video here or click to choose (MP4, MOV, MKV, WebM…)",
      function () { syncPlan(); });

    var presetSel = h.select([
      ["10", "10 MB — small share / slow networks"],
      ["16", "16 MB — WhatsApp document-ish size"],
      ["25", "25 MB — email-friendly"],
      ["50", "50 MB — better quality"],
      ["custom", "Custom size…"]
    ], "16");
    var customIn = h.input("number", 20, "MB");
    customIn.min = 1; customIn.step = 1;
    var customField = h.field("Custom target (MB)", customIn);
    customField.hidden = true;

    function targetMB() {
      if (presetSel.value === "custom") {
        var v = parseFloat(customIn.value);
        if (!(v > 0)) throw new Error("Enter a custom target size in MB (more than 0).");
        return v;
      }
      return Number(presetSel.value);
    }

    function currentPlan() {
      var st = state.requireDuration();
      return planCompression({
        durationSec: st.duration, targetMB: targetMB(),
        sourceWidth: st.width, sourceHeight: st.height,
        sourceMB: st.file.size / 1e6, hasAudio: true
      });
    }

    function syncPlan() {
      customField.hidden = presetSel.value !== "custom";
      if (!state.file || !state.duration) { planBox.hidden = true; return; }
      try {
        var plan = currentPlan();
        var rows = [
          ["Target", plan.targetMB + " MB"],
          ["Video bitrate", plan.videoKbps + " kbps"],
          ["Audio bitrate", plan.audioKbps + " kbps"],
          ["Output size (est.)", plan.estimatedMB.toFixed(1) + " MB"]
        ];
        if (plan.width && plan.height &&
            (plan.width !== state.width || plan.height !== state.height))
          rows.push(["Resolution", state.width + "×" + state.height +
            " → " + plan.width + "×" + plan.height + " (scaled down to fit the bitrate)"]);
        h.show(planBox, h.statsRow(rows) +
          (plan.note ? "<p class='note'>" + h.esc(plan.note) + "</p>" : ""));
      } catch (e) {
        h.show(planBox, "<p class='note'>" + h.esc(e.message || e) + "</p>");
      }
    }
    presetSel.addEventListener("change", syncPlan);
    customIn.addEventListener("input", syncPlan);

    var prog = progressBox(h);
    var result = h.resultBox();
    var runBtn = h.btn("🗜 Compress to target size", async function () {
      var st = state.requireDuration();
      var plan = currentPlan();
      var restore = h.busy(runBtn, "Compressing…");
      result.hidden = true;
      try {
        var scaleArgs = [];
        if (plan.width && plan.height &&
            (plan.width !== st.width || plan.height !== st.height))
          scaleArgs = ["-vf", "scale=" + plan.width + ":" + plan.height];
        var videoArgs = ["-c:v", "libx264", "-preset", "ultrafast",
          "-b:v", plan.videoKbps + "k",
          "-maxrate", Math.round(plan.videoKbps * 1.5) + "k",
          "-bufsize", Math.round(plan.videoKbps * 2) + "k"];
        var audioArgs = plan.audioKbps > 0
          ? ["-c:a", "aac", "-b:a", plan.audioKbps + "k"] : ["-an"];

        var outcome = await withFFmpeg(h, st.file, prog,
          ["output.mp4", "ffpass-0.log", "ffpass-0.log.mbtree", "pass1.null"],
          async function (ff, inName, setP) {
            var twoPass = true;
            /* Pass 1: analyse. If it fails in this browser, fall back to
               one-pass ABR rather than failing the whole job. */
            progressCb = function (p) { setP(p * 0.45, "Pass 1 of 2 (analysing)…"); };
            var code1 = await ff.exec(["-y", "-i", inName].concat(scaleArgs, videoArgs,
              ["-pass", "1", "-passlogfile", "ffpass", "-an", "-f", "null", "pass1.null"]));
            if (code1 !== 0) twoPass = false;
            progressCb = function (p) {
              setP(twoPass ? 0.45 + p * 0.55 : p,
                twoPass ? "Pass 2 of 2 (encoding)…" : "Encoding (one-pass)…");
            };
            var passArgs = twoPass ? ["-pass", "2", "-passlogfile", "ffpass"] : [];
            await execChecked(ff, ["-i", inName].concat(scaleArgs, videoArgs, passArgs,
              audioArgs, ["-movflags", "+faststart", "output.mp4"]));
            progressCb = null;
            var data = await ff.readFile("output.mp4");
            return { blob: new Blob([data], { type: "video/mp4" }), twoPass: twoPass };
          });

        var actualMB = outcome.blob.size / 1e6;
        var within = actualMB <= plan.targetMB * 1.05;
        h.show(result, h.statsRow([
          ["Target", plan.targetMB + " MB"],
          ["Actual", actualMB.toFixed(2) + " MB"],
          ["Original", h.fmtBytes(st.file.size)],
          ["Method", outcome.twoPass ? "Two-pass" : "One-pass (fallback)"]
        ]) + "<p class='note'>" + h.esc(within
          ? "Within target. Bitrate-based sizing is an estimate, so small differences from the target are normal."
          : "Slightly over target — bitrate sizing is an estimate and container/audio overhead varies. " +
            "Run again with a target ~10% smaller if you need to be strictly under a limit.") + "</p>");
        h.download(outcome.blob,
          h.baseName(st.file.name) + "-under-" + plan.targetMB + "mb.mp4");
        h.toast("Compressed video downloaded (" + actualMB.toFixed(1) + " MB).");
      } finally { restore(); prog.hide(); }
    });

    root.append(
      h.row(h.field("Target size", presetSel), customField),
      planBox,
      h.actions(runBtn), prog.wrap, result,
      h.note("How it works: video bitrate = (target size × 8 ÷ duration) − audio (128 kbps, less for tiny targets), " +
        "with resolution scaled down when the bitrate can't support it, then a two-pass H.264 encode " +
        "(one-pass fallback if pass 1 fails). Honest caps: sizing is an estimate (±~5% is normal), very small " +
        "targets for long videos will look rough or overshoot, and files over ~200 MB may run out of browser memory. " +
        FFMPEG_NOTE));
    syncPlan();
  });
})();
