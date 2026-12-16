/* ToolsForAll — Video & Audio tools. Recorders use MediaRecorder; audio file
   tools decode/process with WebAudio and encode WAV locally; video tools (and
   MP3/OGG encoding) use ffmpeg.wasm (single-thread) loaded from CDN.
   Nothing is uploaded anywhere. */
(function () {
  "use strict";
  var R = window.TFA.register;

  /* ================= shared helpers ================= */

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

  function numVal(input, label) {
    var v = parseFloat(input.value);
    if (isNaN(v)) throw new Error("Enter a valid number for " + label + ".");
    return v;
  }

  function stamp() {
    var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + "-" +
      p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  function pickMime(candidates) {
    if (typeof MediaRecorder === "undefined") return "";
    for (var i = 0; i < candidates.length; i++) {
      try { if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i]; } catch (e) { /* ignore */ }
    }
    return "";
  }

  function extFromMime(mime, fallback) {
    mime = String(mime || "").toLowerCase();
    if (mime.indexOf("mp4") >= 0 || mime.indexOf("m4a") >= 0 || mime.indexOf("aac") >= 0) return "m4a";
    if (mime.indexOf("ogg") >= 0) return "ogg";
    if (mime.indexOf("webm") >= 0) return "webm";
    if (mime.indexOf("mpeg") >= 0) return "mp3";
    return fallback || "webm";
  }

  function permError(e, what) {
    var name = (e && e.name) || "";
    if (name === "NotAllowedError" || name === "SecurityError")
      return new Error(what + " permission was denied. Allow it in your browser's site settings, then try again.");
    if (name === "NotFoundError" || name === "OverconstrainedError")
      return new Error("No suitable device was found for " + what.toLowerCase() + ".");
    if (name === "NotReadableError")
      return new Error(what + " is busy or blocked by another app. Close other apps using it and retry.");
    return new Error("Could not start " + what.toLowerCase() + ": " + ((e && e.message) || e));
  }

  /* ---------- WebAudio: decode / render / WAV encode ---------- */

  async function decodeAudio(file) {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error("Your browser does not support WebAudio, so audio files can't be processed here. Try Chrome, Edge, Firefox or Safari 14.1+.");
    var ctx = new AC();
    try {
      var buf = await file.arrayBuffer();
      return await ctx.decodeAudioData(buf);
    } catch (e) {
      throw new Error("Your browser could not decode \"" + file.name + "\". Supported formats depend on the browser — MP3, WAV, OGG, M4A/AAC and FLAC usually work.");
    } finally {
      if (ctx.close) ctx.close().catch(function () { });
    }
  }

  /* Render a (possibly trimmed / gained / speed-changed / faded) copy offline. */
  async function renderAudio(buffer, opts) {
    opts = opts || {};
    var start = opts.start || 0;
    var dur = opts.duration != null ? opts.duration : buffer.duration - start;
    var rate = opts.rate || 1;
    var gain = opts.gain != null ? opts.gain : 1;
    var sr = opts.sampleRate || buffer.sampleRate;
    var ch = opts.mono ? 1 : buffer.numberOfChannels;
    var len = Math.max(1, Math.ceil((dur / rate) * sr));
    var oc = new OfflineAudioContext(ch, len, sr);
    var src = oc.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    var g = oc.createGain();
    var outDur = len / sr;
    var fadeIn = Math.min(opts.fadeIn || 0, outDur);
    var fadeOut = Math.min(opts.fadeOut || 0, outDur);
    if (fadeIn > 0) {
      g.gain.setValueAtTime(0, 0);
      g.gain.linearRampToValueAtTime(gain, fadeIn);
    } else {
      g.gain.setValueAtTime(gain, 0);
    }
    if (fadeOut > 0 && outDur - fadeOut > fadeIn) {
      g.gain.setValueAtTime(gain, outDur - fadeOut);
      g.gain.linearRampToValueAtTime(0, outDur);
    }
    src.connect(g);
    g.connect(oc.destination);
    src.start(0, start, dur);
    return oc.startRendering();
  }

  /* 16-bit PCM WAV encoder. */
  function encodeWAV(buffer) {
    var ch = buffer.numberOfChannels, sr = buffer.sampleRate, len = buffer.length;
    var bytesPerSample = 2, blockAlign = ch * bytesPerSample;
    var dataSize = len * blockAlign;
    var ab = new ArrayBuffer(44 + dataSize);
    var v = new DataView(ab);
    function wstr(off, s) { for (var i = 0; i < s.length; i++) v.setUint8(off + i, s.charCodeAt(i)); }
    wstr(0, "RIFF"); v.setUint32(4, 36 + dataSize, true); wstr(8, "WAVE");
    wstr(12, "fmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
    v.setUint16(22, ch, true); v.setUint32(24, sr, true);
    v.setUint32(28, sr * blockAlign, true); v.setUint16(32, blockAlign, true);
    v.setUint16(34, 16, true); wstr(36, "data"); v.setUint32(40, dataSize, true);
    var channels = [];
    for (var c = 0; c < ch; c++) channels.push(buffer.getChannelData(c));
    var off = 44;
    for (var i = 0; i < len; i++) {
      for (var c2 = 0; c2 < ch; c2++) {
        var s = clamp(channels[c2][i], -1, 1);
        v.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
        off += 2;
      }
    }
    return new Blob([ab], { type: "audio/wav" });
  }

  /* Approximate peak amplitude (sampled for very long files). */
  function peakLevel(buffer) {
    var peak = 0;
    for (var c = 0; c < buffer.numberOfChannels; c++) {
      var d = buffer.getChannelData(c);
      var step = Math.max(1, Math.floor(d.length / 4000000));
      for (var i = 0; i < d.length; i += step) {
        var a = Math.abs(d[i]);
        if (a > peak) peak = a;
      }
    }
    return peak;
  }

  function computePeaks(buffer, buckets) {
    var peaks = new Array(buckets).fill(0);
    var len = buffer.length;
    for (var c = 0; c < buffer.numberOfChannels; c++) {
      var d = buffer.getChannelData(c);
      var per = len / buckets;
      var step = Math.max(1, Math.floor(per / 200));
      for (var b = 0; b < buckets; b++) {
        var from = Math.floor(b * per), to = Math.min(len, Math.floor((b + 1) * per));
        for (var i = from; i < to; i += step) {
          var a = Math.abs(d[i]);
          if (a > peaks[b]) peaks[b] = a;
        }
      }
    }
    return peaks;
  }

  function drawWave(canvas, peaks, duration, selStart, selEnd) {
    var W = canvas.width, H = canvas.height;
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, W, H);
    if (!peaks || !peaks.length) return;
    var n = peaks.length, barW = W / n;
    for (var i = 0; i < n; i++) {
      var t = (i / n) * duration;
      var inSel = selStart == null || (t >= selStart && t <= selEnd);
      ctx.fillStyle = inSel ? "#2563eb" : "rgba(140,150,170,0.55)";
      var hgt = Math.max(2, peaks[i] * (H - 10));
      ctx.fillRect(i * barW, (H - hgt) / 2, Math.max(1, barW - 1), hgt);
    }
    if (selStart != null && duration > 0) {
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect((selStart / duration) * W - 1, 0, 2, H);
      ctx.fillRect((selEnd / duration) * W - 1, 0, 2, H);
    }
  }

  /* Audio file picker: decodes, shows stats + preview + waveform.
     opts: {label, accept, decodeOptional, onLoad(state)} */
  function audioPicker(root, h, opts) {
    opts = opts || {};
    var state = { file: null, buffer: null, url: null, peaks: null };
    var info = h.resultBox();
    var preview = h.el("audio");
    preview.controls = true;
    preview.style.width = "100%";
    preview.hidden = true;
    var wave = h.canvas(900, 120);
    wave.style.width = "100%";
    wave.style.display = "block";
    wave.hidden = true;
    state.drawWave = function (s, e) {
      if (state.buffer && state.peaks) drawWave(wave, state.peaks, state.buffer.duration, s, e);
    };
    state.previewEl = preview;
    state.require = function () {
      if (!state.file) throw new Error("Choose an audio file first.");
      if (!state.buffer) throw new Error("This file couldn't be decoded by your browser, so this tool can't process it. Try MP3, WAV, OGG or M4A.");
      return state;
    };
    var drop = h.fileDrop({
      label: opts.label || "Drop an audio file here or click to choose",
      accept: opts.accept || "audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.webm",
      onFiles: async function (files) {
        var f = files[0];
        if (f.size > 60 * 1048576)
          h.toast("Large file (" + h.fmtBytes(f.size) + ") — decoding may take a while and use a lot of memory.");
        var buffer = null, decodeErr = null;
        try { buffer = await decodeAudio(f); } catch (e) { decodeErr = e; }
        if (!buffer && !opts.decodeOptional) throw decodeErr;
        if (state.url) URL.revokeObjectURL(state.url);
        state.file = f;
        state.buffer = buffer;
        state.url = URL.createObjectURL(f);
        state.peaks = buffer ? computePeaks(buffer, 360) : null;
        var stats = [["File", f.name], ["Size", h.fmtBytes(f.size)]];
        if (buffer) {
          stats.splice(1, 0,
            ["Duration", fmtClock(buffer.duration)],
            ["Sample rate", (buffer.sampleRate / 1000) + " kHz"],
            ["Channels", buffer.numberOfChannels === 1 ? "Mono" : buffer.numberOfChannels === 2 ? "Stereo" : String(buffer.numberOfChannels)]);
        }
        h.show(info, h.statsRow(stats));
        if (!buffer)
          info.appendChild(h.note("Preview unavailable: your browser can't decode this format. MP3/OGG output below uses the ffmpeg engine and may still work."));
        preview.src = state.url;
        preview.hidden = false;
        wave.hidden = !buffer;
        state.drawWave(null, null);
        if (opts.onLoad) opts.onLoad(state);
      }
    });
    root.append(drop, info, preview, wave);
    return state;
  }

  /* Start/end segment controls (seconds inputs + sliders) for trimmer/ringtone. */
  function segmentControls(h, opts) {
    opts = opts || {};
    var duration = 0;
    var startIn = h.input("number", 0); startIn.min = 0; startIn.step = 0.1;
    var endIn = h.input("number", 0); endIn.min = 0; endIn.step = 0.1;
    var startRange = h.range(0, 100, 0, 0.1);
    var endRange = h.range(0, 100, 0, 0.1);
    startRange.disabled = endRange.disabled = true;
    var label = h.el("div", "hint", "Choose a file first, then set the start and end.");
    function values() {
      return { start: parseFloat(startIn.value) || 0, end: parseFloat(endIn.value) || 0 };
    }
    function sync(source) {
      if (!duration) return;
      var v = values();
      if (source === "startRange") v.start = parseFloat(startRange.value);
      if (source === "endRange") v.end = parseFloat(endRange.value);
      v.start = clamp(v.start, 0, Math.max(0, duration - 0.1));
      v.end = clamp(v.end, 0.1, duration);
      if (source !== "startIn") startIn.value = v.start.toFixed(1);
      if (source !== "endIn") endIn.value = v.end.toFixed(1);
      startRange.value = v.start;
      endRange.value = v.end;
      var len = v.end - v.start;
      var txt = "Selected: " + fmtClock(v.start) + " – " + fmtClock(v.end) +
        " (" + len.toFixed(1) + "s of " + fmtClock(duration) + " total)";
      if (len <= 0) txt += " — end must be after start.";
      else if (opts.maxLen && len > opts.maxLen)
        txt += " — too long: maximum is " + opts.maxLen + "s, shorten the selection.";
      label.textContent = txt;
      if (opts.onChange) opts.onChange(v.start, v.end);
    }
    startIn.addEventListener("input", function () { sync("startIn"); });
    endIn.addEventListener("input", function () { sync("endIn"); });
    startRange.addEventListener("input", function () { sync("startRange"); });
    endRange.addEventListener("input", function () { sync("endRange"); });
    var wrap = h.el("div");
    wrap.append(
      h.row(h.field("Start (seconds)", startIn), h.field("End (seconds)", endIn)),
      h.field("Start", startRange), h.field("End", endRange), label);
    return {
      wrap: wrap,
      setDuration: function (d) {
        duration = d;
        startRange.max = endRange.max = d;
        startRange.disabled = endRange.disabled = false;
        startIn.value = 0;
        endIn.value = Math.min(d, opts.defaultLen || d).toFixed(1);
        sync();
      },
      get: function () {
        if (!duration) throw new Error("Choose an audio file first.");
        var v = values();
        if (v.end <= v.start) throw new Error("End time must be after the start time.");
        if (v.start < 0 || v.end > duration + 0.05)
          throw new Error("Selection must be within the file (0 – " + duration.toFixed(1) + "s).");
        if (opts.maxLen && v.end - v.start > opts.maxLen)
          throw new Error("Selection is " + (v.end - v.start).toFixed(1) + "s — maximum here is " + opts.maxLen + "s. Shorten it and retry.");
        return { start: v.start, end: Math.min(v.end, duration), length: Math.min(v.end, duration) - v.start };
      },
      values: values
    };
  }

  var segTimer = null;
  function playSegment(media, start, end) {
    if (segTimer) clearTimeout(segTimer);
    try { media.currentTime = start; } catch (e) { /* not seekable yet */ }
    var p = media.play();
    if (p && p.catch) p.catch(function () { });
    segTimer = setTimeout(function () { media.pause(); }, Math.max(100, (end - start) * 1000));
  }

  /* ---------- ffmpeg.wasm (singleton) ---------- */

  var ffmpegPromise = null, ffmpegBusy = false, progressCb = null;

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

  /* Run one ffmpeg job. buildArgs(inputName) -> args array (output name appended by caller inside args). */
  async function runFFmpeg(h, file, buildArgs, outName, mime, prog, failHint) {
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
      progressCb = function (p) { prog.set(3 + p * 95, "Processing… " + Math.round(p * 100) + "%"); };
      prog.set(3, "Processing… 0%");
      var code = await ff.exec(["-y"].concat(buildArgs(inName)));
      progressCb = null;
      if (code !== 0)
        throw new Error("Processing failed. " + (failHint || "The file may be corrupt, in an unsupported format, or too large for browser memory (best under ~200 MB)."));
      var data = await ff.readFile(outName);
      prog.set(100, "Done.");
      return new Blob([data], { type: mime });
    } catch (e) {
      progressCb = null;
      if (e && /Processing failed|already running/.test(e.message || "")) throw e;
      throw new Error("Video engine error: " + ((e && e.message) || e) +
        " — first use needs internet to download the ~32 MB engine; very large files can also run out of browser memory.");
    } finally {
      ffmpegBusy = false;
      if (ff) {
        try { await ff.deleteFile(inName); } catch (e) { /* ignore */ }
        try { await ff.deleteFile(outName); } catch (e) { /* ignore */ }
      }
    }
  }

  var FFMPEG_NOTE = "First use downloads a ~32 MB processing engine (cached after that). " +
    "Works best with files under ~200 MB; long or high-resolution videos can be slow, especially on phones. " +
    "Your file is processed in this browser — nothing is uploaded.";

  /* Video file picker with preview + duration. */
  function videoPicker(root, h, label, onLoad) {
    var state = { file: null, url: null, duration: null };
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
    var drop = h.fileDrop({
      label: label || "Drop a video here or click to choose",
      accept: "video/*,.mp4,.mov,.mkv,.webm,.avi,.m4v,.wmv,.flv,.3gp",
      onFiles: function (files) {
        var f = files[0];
        if (state.url) URL.revokeObjectURL(state.url);
        state.file = f;
        state.duration = null;
        state.url = URL.createObjectURL(f);
        if (f.size > 200 * 1048576)
          h.toast("Large file (" + h.fmtBytes(f.size) + ") — browser processing may be slow or run out of memory. Under ~200 MB works best.");
        h.show(info, h.statsRow([["File", f.name], ["Size", h.fmtBytes(f.size)]]));
        preview.src = state.url;
        preview.hidden = false;
        preview.onloadedmetadata = function () {
          if (isFinite(preview.duration) && preview.duration > 0) {
            state.duration = preview.duration;
            h.show(info, h.statsRow([
              ["File", f.name], ["Size", h.fmtBytes(f.size)],
              ["Duration", fmtClock(preview.duration)],
              ["Resolution", preview.videoWidth + " × " + preview.videoHeight]
            ]));
          }
          if (onLoad) onLoad(state);
        };
        preview.onerror = function () {
          info.appendChild(h.note("Preview unavailable for this format in your browser — processing below may still work."));
          if (onLoad) onLoad(state);
        };
        if (onLoad) onLoad(state);
      }
    });
    root.append(drop, info, preview);
    return state;
  }

  /* ================= recorders ================= */

  R("voice-recorder", function (root, h) {
    var timer = h.el("div", null, "0:00.0");
    timer.style.cssText = "font-size:34px;font-weight:700;font-variant-numeric:tabular-nums;margin:6px 0";
    var meterOuter = h.el("div");
    meterOuter.style.cssText = "height:10px;background:rgba(128,140,160,.25);border-radius:6px;overflow:hidden;max-width:420px";
    var meter = h.el("div");
    meter.style.cssText = "height:100%;width:0%;background:#16a34a;transition:width .08s";
    meterOuter.appendChild(meter);
    var status = h.el("div", "hint", "Press Start recording and allow microphone access.");
    var result = h.resultBox();

    var stream = null, recorder = null, chunks = [], mime = "";
    var elapsedBefore = 0, startedAt = 0, tick = null, raf = null, audioCtx = null;
    var recBlob = null, recExt = "webm", recUrl = null, recSecs = 0;

    var startBtn, pauseBtn, stopBtn;
    function setButtons(state) {
      startBtn.disabled = state !== "idle";
      pauseBtn.disabled = !(state === "recording" || state === "paused") ||
        !(recorder && typeof recorder.pause === "function");
      pauseBtn.textContent = state === "paused" ? "▶ Resume" : "⏸ Pause";
      stopBtn.disabled = !(state === "recording" || state === "paused");
    }
    function elapsed() {
      return elapsedBefore + (startedAt ? (Date.now() - startedAt) / 1000 : 0);
    }
    function startTick() {
      stopTick();
      tick = setInterval(function () { timer.textContent = fmtClock(elapsed()); }, 100);
    }
    function stopTick() { if (tick) { clearInterval(tick); tick = null; } }
    function stopMeter() {
      if (raf) cancelAnimationFrame(raf);
      raf = null;
      meter.style.width = "0%";
      if (audioCtx) { audioCtx.close().catch(function () { }); audioCtx = null; }
    }
    function cleanupStream() {
      if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
      stream = null;
    }

    startBtn = h.btn("● Start recording", async function () {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
        throw new Error("Microphone recording needs a secure (HTTPS) page and a modern browser. Try Chrome, Edge, Firefox or Safari 14.1+.");
      if (typeof MediaRecorder === "undefined")
        throw new Error("This browser doesn't support MediaRecorder. Try Chrome, Edge, Firefox, or Safari 14.1+.");
      var restore = h.busy(startBtn, "Waiting for permission…");
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true }
        });
      } catch (e) { restore(); throw permError(e, "Microphone"); }
      restore();
      mime = pickMime(["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4", "audio/aac"]);
      try {
        recorder = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 128000 } : undefined);
      } catch (e) {
        recorder = new MediaRecorder(stream);
      }
      mime = recorder.mimeType || mime;
      chunks = [];
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onerror = function () { h.toast("Recording error — please try again.", true); };
      recorder.onstop = function () {
        stopTick(); stopMeter(); cleanupStream();
        recSecs = elapsedBefore;
        timer.textContent = fmtClock(recSecs);
        recBlob = new Blob(chunks, { type: mime || "audio/webm" });
        recExt = extFromMime(mime, "webm");
        if (recUrl) URL.revokeObjectURL(recUrl);
        recUrl = URL.createObjectURL(recBlob);
        h.show(result, h.statsRow([
          ["Duration", fmtClock(recSecs)], ["Size", h.fmtBytes(recBlob.size)],
          ["Format", recExt.toUpperCase()]
        ]));
        var player = h.el("audio");
        player.controls = true;
        player.src = recUrl;
        player.style.width = "100%";
        result.append(player, h.actions(h.btn("⬇ Download recording (." + recExt + ")", function () {
          h.download(recBlob, "voice-recording-" + stamp() + "." + recExt);
        })));
        status.textContent = "Done. Download it, or press Start to record again.";
        setButtons("idle");
      };
      elapsedBefore = 0;
      startedAt = Date.now();
      recorder.start(250);
      startTick();
      /* level meter */
      try {
        var AC = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AC();
        if (audioCtx.resume) audioCtx.resume();
        var analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        audioCtx.createMediaStreamSource(stream).connect(analyser);
        var data = new Uint8Array(analyser.frequencyBinCount);
        var loop = function () {
          analyser.getByteTimeDomainData(data);
          var sum = 0;
          for (var i = 0; i < data.length; i++) { var d = (data[i] - 128) / 128; sum += d * d; }
          var rms = Math.sqrt(sum / data.length);
          meter.style.width = clamp(rms * 320, 0, 100) + "%";
          raf = requestAnimationFrame(loop);
        };
        loop();
      } catch (e) { /* meter is optional */ }
      result.hidden = true;
      status.textContent = "Recording… speak now.";
      setButtons("recording");
    });
    pauseBtn = h.btn("⏸ Pause", function () {
      if (!recorder) return;
      if (recorder.state === "recording") {
        recorder.pause();
        elapsedBefore = elapsed();
        startedAt = 0;
        stopTick();
        timer.textContent = fmtClock(elapsedBefore);
        status.textContent = "Paused.";
        setButtons("paused");
      } else if (recorder.state === "paused") {
        recorder.resume();
        startedAt = Date.now();
        startTick();
        status.textContent = "Recording…";
        setButtons("recording");
      }
    }, "ghost");
    stopBtn = h.btn("■ Stop", function () {
      if (!recorder || recorder.state === "inactive") return;
      elapsedBefore = elapsed();
      startedAt = 0;
      recorder.stop();
      status.textContent = "Finishing…";
      setButtons("idle");
      startBtn.disabled = true;
    }, "ghost");
    setButtons("idle");

    root.append(
      h.note("Records from your microphone, entirely in this browser — nothing is uploaded. " +
        "Chrome/Edge/Firefox save WebM/OGG (Opus); Safari saves M4A. All play in modern players and browsers."),
      timer, meterOuter, status, h.actions(startBtn, pauseBtn, stopBtn), result);
  });

  R("screen-recorder", function (root, h) {
    var micCheck = h.checkbox("Also record my microphone (mixed with system audio)", false);
    var timer = h.el("div", null, "0:00.0");
    timer.style.cssText = "font-size:34px;font-weight:700;font-variant-numeric:tabular-nums;margin:6px 0";
    var status = h.el("div", "hint", "Press Start, then choose a screen, window or browser tab to share.");
    var live = h.el("video");
    live.muted = true; live.playsInline = true;
    live.style.cssText = "width:100%;max-height:340px;display:block;background:#000";
    live.hidden = true;
    var result = h.resultBox();

    var displayStream = null, micStream = null, audioCtx = null, recorder = null;
    var chunks = [], mime = "", startedAt = 0, tick = null;
    var recBlob = null, recExt = "webm", recUrl = null;

    var startBtn, stopBtn;
    function setButtons(recording) {
      startBtn.disabled = recording;
      stopBtn.disabled = !recording;
      micCheck.input.disabled = recording;
    }
    function cleanup() {
      if (tick) { clearInterval(tick); tick = null; }
      [displayStream, micStream].forEach(function (s) {
        if (s) s.getTracks().forEach(function (t) { t.stop(); });
      });
      displayStream = micStream = null;
      if (audioCtx) { audioCtx.close().catch(function () { }); audioCtx = null; }
      live.srcObject = null;
      live.hidden = true;
    }

    startBtn = h.btn("● Start recording", async function () {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia)
        throw new Error("Screen recording isn't available in this browser (it's mainly a desktop Chrome/Edge/Firefox feature; most phone browsers don't support it).");
      if (typeof MediaRecorder === "undefined")
        throw new Error("This browser doesn't support MediaRecorder. Try desktop Chrome, Edge or Firefox.");
      var restore = h.busy(startBtn, "Choose what to share…");
      try {
        try {
          displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: { frameRate: { ideal: 30 } }, audio: true
          });
        } catch (e1) {
          if (e1 && (e1.name === "NotSupportedError" || e1.name === "TypeError")) {
            displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
          } else throw e1;
        }
      } catch (e) { restore(); throw permError(e, "Screen sharing"); }
      restore();

      var recordStream = displayStream;
      var hasSystemAudio = displayStream.getAudioTracks().length > 0;
      if (micCheck.input.checked) {
        try {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true }
          });
          var AC = window.AudioContext || window.webkitAudioContext;
          audioCtx = new AC();
          if (audioCtx.resume) await audioCtx.resume();
          var dest = audioCtx.createMediaStreamDestination();
          if (hasSystemAudio)
            audioCtx.createMediaStreamSource(new MediaStream(displayStream.getAudioTracks())).connect(dest);
          audioCtx.createMediaStreamSource(micStream).connect(dest);
          recordStream = new MediaStream(
            displayStream.getVideoTracks().concat(dest.stream.getAudioTracks()));
        } catch (e) {
          micStream = null;
          h.toast("Microphone unavailable — recording screen" + (hasSystemAudio ? " + system audio" : "") + " only.");
        }
      }

      mime = pickMime(["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]);
      try {
        recorder = new MediaRecorder(recordStream,
          mime ? { mimeType: mime, videoBitsPerSecond: 5000000, audioBitsPerSecond: 128000 } : undefined);
      } catch (e) {
        recorder = new MediaRecorder(recordStream);
      }
      mime = recorder.mimeType || mime;
      chunks = [];
      recorder.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onerror = function () { h.toast("Recording error — please try again.", true); };
      recorder.onstop = function () {
        var secs = (Date.now() - startedAt) / 1000;
        cleanup();
        timer.textContent = fmtClock(secs);
        recBlob = new Blob(chunks, { type: mime || "video/webm" });
        recExt = mime && mime.indexOf("mp4") >= 0 ? "mp4" : "webm";
        if (recUrl) URL.revokeObjectURL(recUrl);
        recUrl = URL.createObjectURL(recBlob);
        h.show(result, h.statsRow([
          ["Duration", fmtClock(secs)], ["Size", h.fmtBytes(recBlob.size)],
          ["Format", recExt.toUpperCase()]
        ]));
        var player = h.el("video");
        player.controls = true; player.playsInline = true;
        player.src = recUrl;
        player.style.cssText = "width:100%;max-height:340px;display:block";
        result.append(player, h.actions(h.btn("⬇ Download recording (." + recExt + ")", function () {
          h.download(recBlob, "screen-recording-" + stamp() + "." + recExt);
        })));
        status.textContent = "Done. Download it, or press Start to record again.";
        setButtons(false);
      };
      /* user clicked the browser's own "Stop sharing" */
      var vTrack = displayStream.getVideoTracks()[0];
      if (vTrack) vTrack.addEventListener("ended", function () {
        if (recorder && recorder.state !== "inactive") recorder.stop();
      });

      live.srcObject = displayStream;
      live.hidden = false;
      live.play().catch(function () { });
      result.hidden = true;
      startedAt = Date.now();
      recorder.start(500);
      tick = setInterval(function () {
        timer.textContent = fmtClock((Date.now() - startedAt) / 1000);
      }, 100);
      status.textContent = "Recording…" +
        (hasSystemAudio ? " (system audio included)" : " (no system audio — tip: share a Chrome tab and tick \"Share tab audio\")") +
        (micStream ? " + microphone." : ".");
      setButtons(true);
    });
    stopBtn = h.btn("■ Stop", function () {
      if (recorder && recorder.state !== "inactive") {
        recorder.stop();
        status.textContent = "Finishing…";
        stopBtn.disabled = true;
      }
    }, "ghost");
    setButtons(false);

    root.append(
      h.note("Records your screen in this browser — nothing is uploaded. Best on desktop Chrome/Edge. " +
        "System audio is only captured when you share a browser tab (tick \"Share tab audio\") or, on Windows, the whole screen; " +
        "macOS usually can't share system audio. Saved as WebM (MP4 on Safari where supported)."),
      micCheck.wrap, timer, status, h.actions(startBtn, stopBtn), live, result);
  });

  /* ================= audio file tools ================= */

  R("audio-trimmer", function (root, h) {
    var state, seg;
    seg = segmentControls(h, {
      onChange: function (s, e) { if (state) state.drawWave(s, e); }
    });
    state = audioPicker(root, h, {
      label: "Drop an audio file here or click to choose (MP3, WAV, OGG, M4A…)",
      onLoad: function (st) { seg.setDuration(st.buffer.duration); }
    });
    var dlBtn = h.btn("✂ Trim & download WAV", async function () {
      var st = state.require();
      var sel = seg.get();
      var restore = h.busy(dlBtn, "Trimming…");
      try {
        var out = await renderAudio(st.buffer, { start: sel.start, duration: sel.length });
        h.download(encodeWAV(out), h.baseName(st.file.name) + "-trimmed.wav");
        h.toast("Trimmed clip downloaded (" + sel.length.toFixed(1) + "s).");
      } finally { restore(); }
    });
    root.append(seg.wrap, h.actions(
      h.btn("▶ Preview selection", function () {
        var st = state.require();
        var sel = seg.get();
        playSegment(st.previewEl, sel.start, sel.end);
      }, "ghost"),
      dlBtn),
      h.note("Output is WAV (uncompressed, so the file may be larger than an MP3). " +
        "Best with files under ~50 MB. Processed in your browser — nothing is uploaded."));
  });

  R("audio-converter", function (root, h) {
    var state = audioPicker(root, h, {
      label: "Drop an audio file here or click to choose",
      accept: "audio/*,.mp3,.wav,.ogg,.m4a,.aac,.flac,.webm,.wma,.aiff,.aif,.amr,.opus",
      decodeOptional: true
    });
    var fmtSel = h.select([
      ["wav", "WAV — instant, no download, larger file"],
      ["mp3", "MP3 — small file (uses ~32 MB engine, first time)"],
      ["ogg", "OGG (Vorbis) — small file (uses ~32 MB engine, first time)"]
    ], "wav");
    var srSel = h.select([
      ["0", "Keep original sample rate"], ["44100", "44.1 kHz"], ["22050", "22.05 kHz"], ["16000", "16 kHz (voice)"]
    ], "0");
    var monoCheck = h.checkbox("Convert to mono (smaller, good for voice)", false);
    var fmtNote = h.note("");
    var prog = progressBox(h);
    function syncNote() {
      fmtNote.textContent = fmtSel.value === "wav"
        ? "WAV conversion happens instantly with your browser's audio decoder — no engine download. " +
          "Input must be a format your browser can play (MP3/WAV/OGG/M4A/FLAC). Output is uncompressed, so expect a bigger file."
        : FFMPEG_NOTE + " MP3/OGG encoding can also read formats your browser can't play (e.g. WMA).";
      dlBtn.textContent = "🔁 Convert & download " + fmtSel.value.toUpperCase();
    }
    var dlBtn = h.btn("🔁 Convert & download WAV", async function () {
      if (!state.file) throw new Error("Choose an audio file first.");
      var fmt = fmtSel.value;
      var sr = parseInt(srSel.value, 10) || 0;
      var restore = h.busy(dlBtn, "Converting…");
      try {
        if (fmt === "wav") {
          var st = state.require();
          var out = await renderAudio(st.buffer, {
            sampleRate: sr || undefined, mono: monoCheck.input.checked
          });
          h.download(encodeWAV(out), h.baseName(st.file.name) + ".wav");
        } else {
          var outName = "output." + fmt;
          var blob = await runFFmpeg(h, state.file, function (inName) {
            var args = ["-i", inName, "-vn"];
            if (sr) args.push("-ar", String(sr));
            if (monoCheck.input.checked) args.push("-ac", "1");
            if (fmt === "mp3") args.push("-codec:a", "libmp3lame", "-q:a", "2");
            else args.push("-codec:a", "libvorbis", "-q:a", "5");
            args.push(outName);
            return args;
          }, outName, fmt === "mp3" ? "audio/mpeg" : "audio/ogg", prog,
            "The file may be corrupt or in a format even ffmpeg can't read.");
          h.download(blob, h.baseName(state.file.name) + "." + fmt);
        }
        h.toast("Converted file downloaded.");
      } finally { restore(); prog.hide(); }
    });
    fmtSel.addEventListener("change", syncNote);
    root.append(
      h.field("Convert to", fmtSel),
      h.row(h.field("Sample rate", srSel), monoCheck.wrap),
      fmtNote, prog.wrap, h.actions(dlBtn));
    syncNote();
  });

  R("volume-booster", function (root, h) {
    var peak = null;
    var state = audioPicker(root, h, {
      label: "Drop an audio file here or click to choose (MP3, WAV, OGG, M4A…)",
      onLoad: function (st) { peak = peakLevel(st.buffer); sync(); }
    });
    var gainRange = h.range(25, 400, 150, 5);
    var gainLabel = h.el("span", "hint", "");
    var clipCheck = h.checkbox("Prevent clipping (cap loudness at 99% instead of distorting)", true);
    var warn = h.el("div", "hint", "Choose a file to see its current loudness.");
    function gain() { return parseFloat(gainRange.value) / 100; }
    function effectiveGain() {
      var g = gain();
      if (clipCheck.input.checked && peak && peak * g > 0.99) return 0.99 / peak;
      return g;
    }
    var liveCtx = null, liveGain = null, liveSrc = null;
    function sync() {
      var g = gain();
      gainLabel.textContent = Math.round(g * 100) + "% (" +
        (g >= 1 ? "+" : "") + (20 * Math.log10(g)).toFixed(1) + " dB)";
      if (liveGain) liveGain.gain.value = effectiveGain();
      if (peak == null) return;
      if (peak === 0) { warn.textContent = "⚠ This file appears to be silent — boosting won't help."; return; }
      var pct = Math.round(peak * 100);
      if (peak * g > 0.99) {
        warn.textContent = "Current peak: " + pct + "% of maximum. " +
          (clipCheck.input.checked
            ? "Your boost would clip, so it will be capped at " + Math.round(effectiveGain() * 100) +
              "% to stay clean. Untick \"Prevent clipping\" to force full boost (may distort)."
            : "⚠ This will clip and distort the loud parts. Tick \"Prevent clipping\" for a clean result.");
      } else {
        warn.textContent = "Current peak: " + pct + "% of maximum — this boost stays clean (new peak ≈ " +
          Math.round(peak * g * 100) + "%).";
      }
    }
    gainRange.addEventListener("input", sync);
    clipCheck.input.addEventListener("change", sync);
    var previewBtn = h.btn("▶ Preview boosted", function () {
      var st = state.require();
      if (liveSrc) {
        try { liveSrc.stop(); } catch (e) { /* ignore */ }
        liveSrc = null;
        previewBtn.textContent = "▶ Preview boosted";
        return;
      }
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!liveCtx) liveCtx = new AC();
      if (liveCtx.resume) liveCtx.resume();
      liveSrc = liveCtx.createBufferSource();
      liveSrc.buffer = st.buffer;
      liveGain = liveCtx.createGain();
      liveGain.gain.value = effectiveGain();
      liveSrc.connect(liveGain);
      liveGain.connect(liveCtx.destination);
      liveSrc.onended = function () {
        liveSrc = null;
        previewBtn.textContent = "▶ Preview boosted";
      };
      liveSrc.start();
      previewBtn.textContent = "■ Stop preview";
    }, "ghost");
    var dlBtn = h.btn("🔊 Boost & download WAV", async function () {
      var st = state.require();
      if (peak === 0) throw new Error("This file appears to be silent — there's nothing to boost.");
      var restore = h.busy(dlBtn, "Boosting…");
      try {
        var out = await renderAudio(st.buffer, { gain: effectiveGain() });
        h.download(encodeWAV(out), h.baseName(st.file.name) + "-louder.wav");
        h.toast("Boosted file downloaded at " + Math.round(effectiveGain() * 100) + "% volume.");
      } finally { restore(); }
    });
    root.append(
      h.field("Volume", h.row(gainRange, gainLabel), "100% = original. 200% = twice as loud in amplitude (+6 dB)."),
      clipCheck.wrap, warn, h.actions(previewBtn, dlBtn),
      h.note("Output is WAV (uncompressed, larger file). Best with files under ~50 MB. " +
        "Processed in your browser — nothing is uploaded."));
    sync();
  });

  R("audio-speed-changer", function (root, h) {
    var state = audioPicker(root, h, {
      label: "Drop an audio file here or click to choose (MP3, WAV, OGG, M4A…)",
      onLoad: function () { sync(); }
    });
    var speedRange = h.range(25, 300, 100, 5);
    var speedLabel = h.el("span", "hint", "");
    var durLabel = h.el("div", "hint", "Choose a file to see the new duration.");
    function rate() { return parseFloat(speedRange.value) / 100; }
    function sync() {
      speedLabel.textContent = rate().toFixed(2) + "×";
      var el = state.previewEl;
      el.playbackRate = rate();
      el.preservesPitch = false;
      el.webkitPreservesPitch = false;
      if (state.buffer)
        durLabel.textContent = "Duration: " + fmtClock(state.buffer.duration) + " → " +
          fmtClock(state.buffer.duration / rate()) + " at " + rate().toFixed(2) + "×.";
    }
    speedRange.addEventListener("input", sync);
    var presets = [0.5, 0.75, 1, 1.25, 1.5, 2].map(function (p) {
      var b = h.btn(p + "×", function () { speedRange.value = p * 100; sync(); }, "ghost");
      b.style.padding = "4px 10px";
      return b;
    });
    var dlBtn = h.btn("⏩ Change speed & download WAV", async function () {
      var st = state.require();
      if (rate() === 1) throw new Error("Speed is 1.00× (unchanged) — pick a different speed first.");
      var restore = h.busy(dlBtn, "Processing…");
      try {
        var out = await renderAudio(st.buffer, { rate: rate() });
        h.download(encodeWAV(out),
          h.baseName(st.file.name) + "-" + rate().toFixed(2).replace(/0$/, "") + "x.wav");
        h.toast("Speed-changed file downloaded.");
      } finally { restore(); }
    });
    root.append(
      h.field("Speed", h.row(speedRange, speedLabel)),
      h.actions.apply(null, presets),
      durLabel,
      h.actions(h.btn("▶ Preview at this speed", function () {
        state.require();
        sync();
        var p = state.previewEl.play();
        if (p && p.catch) p.catch(function () { });
      }, "ghost"), dlBtn),
      h.note("Honest note: this changes pitch too — faster sounds higher (chipmunk-like), slower sounds deeper, " +
        "like speeding up a tape. Output is WAV. Best with files under ~50 MB; nothing is uploaded."));
    sync();
  });

  R("ringtone-maker", function (root, h) {
    var state, seg;
    seg = segmentControls(h, {
      maxLen: 30, defaultLen: 30,
      onChange: function (s, e) { if (state) state.drawWave(s, e); }
    });
    state = audioPicker(root, h, {
      label: "Drop a song or audio file here or click to choose (MP3, WAV, OGG, M4A…)",
      onLoad: function (st) { seg.setDuration(st.buffer.duration); }
    });
    var fadeIn = h.input("number", 0.3); fadeIn.min = 0; fadeIn.max = 5; fadeIn.step = 0.1;
    var fadeOut = h.input("number", 0.8); fadeOut.min = 0; fadeOut.max = 5; fadeOut.step = 0.1;
    var dlBtn = h.btn("📱 Make ringtone & download WAV", async function () {
      var st = state.require();
      var sel = seg.get();
      var fi = numVal(fadeIn, "fade in"), fo = numVal(fadeOut, "fade out");
      if (fi < 0 || fo < 0 || fi > 5 || fo > 5)
        throw new Error("Fades must be between 0 and 5 seconds.");
      if (fi + fo >= sel.length)
        throw new Error("Fade in + fade out (" + (fi + fo).toFixed(1) + "s) must be shorter than the ringtone (" + sel.length.toFixed(1) + "s).");
      var restore = h.busy(dlBtn, "Making ringtone…");
      try {
        var out = await renderAudio(st.buffer, {
          start: sel.start, duration: sel.length, fadeIn: fi, fadeOut: fo
        });
        h.download(encodeWAV(out), h.baseName(st.file.name) + "-ringtone.wav");
        h.toast("Ringtone downloaded (" + sel.length.toFixed(1) + "s).");
      } finally { restore(); }
    });
    root.append(seg.wrap,
      h.row(h.field("Fade in (seconds)", fadeIn), h.field("Fade out (seconds)", fadeOut)),
      h.actions(h.btn("▶ Preview ringtone", function () {
        var st = state.require();
        var sel = seg.get();
        playSegment(st.previewEl, sel.start, sel.end);
      }, "ghost"), dlBtn),
      h.note("Pick up to 30 seconds (most phones cap ringtones around there). " +
        "Android: copy the WAV to your phone and select it in Settings → Sound → Phone ringtone (some phones prefer it in the Ringtones folder). " +
        "iPhone: WAV can't be set directly — import it via GarageBand (Share → Ringtone) or convert to .m4r with iTunes/Finder. " +
        "Processed in your browser — nothing is uploaded."));
  });

  /* ================= video tools (ffmpeg.wasm) ================= */

  R("mp4-to-mp3", function (root, h) {
    var state = videoPicker(root, h, "Drop a video here or click to choose (MP4, MOV, MKV, WebM…)");
    var qSel = h.select([
      ["128", "128 kbps — smaller file"], ["192", "192 kbps — recommended"], ["320", "320 kbps — best quality"]
    ], "192");
    var prog = progressBox(h);
    var dlBtn = h.btn("🎵 Extract MP3 & download", async function () {
      var st = state.require();
      var restore = h.busy(dlBtn, "Extracting…");
      try {
        var blob = await runFFmpeg(h, st.file, function (inName) {
          return ["-i", inName, "-vn", "-codec:a", "libmp3lame", "-b:a", qSel.value + "k", "output.mp3"];
        }, "output.mp3", "audio/mpeg", prog,
          "The video may have no audio track, or be too large for browser memory (best under ~200 MB).");
        h.download(blob, h.baseName(st.file.name) + ".mp3");
        h.toast("MP3 downloaded.");
      } finally { restore(); prog.hide(); }
    });
    root.append(h.field("MP3 quality", qSel), h.note(FFMPEG_NOTE), prog.wrap, h.actions(dlBtn));
  });

  R("trim-video", function (root, h) {
    var startIn = h.input("number", 0); startIn.min = 0; startIn.step = 0.5;
    var endIn = h.input("number", 0); endIn.min = 0; endIn.step = 0.5;
    var lenLabel = h.el("div", "hint", "Choose a video first, then set start and end in seconds.");
    var state = videoPicker(root, h, "Drop a video here or click to choose (MP4, MOV, MKV, WebM…)",
      function (st) {
        if (st.duration) {
          startIn.value = 0;
          endIn.value = Math.floor(st.duration * 2) / 2;
          sync();
        }
      });
    function sync() {
      var s = parseFloat(startIn.value) || 0, e = parseFloat(endIn.value) || 0;
      lenLabel.textContent = e > s
        ? "Clip length: " + (e - s).toFixed(1) + "s" +
          (state.duration ? " of " + fmtClock(state.duration) + " total." : ".")
        : "End must be after start.";
    }
    startIn.addEventListener("input", sync);
    endIn.addEventListener("input", sync);
    var prog = progressBox(h);
    var dlBtn = h.btn("✂ Trim & download MP4", async function () {
      var st = state.require();
      var s = numVal(startIn, "start"), e = numVal(endIn, "end");
      if (s < 0) throw new Error("Start can't be negative.");
      if (e <= s) throw new Error("End time must be after the start time.");
      if (st.duration && s >= st.duration)
        throw new Error("Start (" + s + "s) is beyond the video length (" + st.duration.toFixed(1) + "s).");
      var restore = h.busy(dlBtn, "Trimming…");
      try {
        var blob = await runFFmpeg(h, st.file, function (inName) {
          return ["-ss", String(s), "-i", inName, "-t", String(e - s),
            "-c:v", "libx264", "-preset", "ultrafast", "-crf", "23",
            "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", "output.mp4"];
        }, "output.mp4", "video/mp4", prog,
          "The file may be corrupt/unsupported, or too large for browser memory. Shorter, smaller clips work best.");
        h.download(blob, h.baseName(st.file.name) + "-trimmed.mp4");
        h.toast("Trimmed video downloaded.");
      } finally { restore(); prog.hide(); }
    });
    root.append(
      h.row(h.field("Start (seconds)", startIn), h.field("End (seconds)", endIn)),
      lenLabel,
      h.actions(h.btn("▶ Preview selection", function () {
        var st = state.require();
        var s = numVal(startIn, "start"), e = numVal(endIn, "end");
        if (e <= s) throw new Error("End time must be after the start time.");
        playSegment(st.previewEl, s, e);
      }, "ghost"), dlBtn),
      h.note("Re-encodes for frame-accurate cuts, so it's slower than stream-copy tools — " +
        "keep clips short and files under ~200 MB (a 1-minute 1080p clip can take a while on a phone). " + FFMPEG_NOTE),
      prog.wrap);
  });

  R("mute-video", function (root, h) {
    var state = videoPicker(root, h, "Drop a video here or click to choose (MP4, MOV, MKV, WebM…)");
    var prog = progressBox(h);
    var dlBtn = h.btn("🔇 Remove audio & download", async function () {
      var st = state.require();
      var m = /\.([a-z0-9]{1,5})$/i.exec(st.file.name || "");
      var ext = m ? m[1].toLowerCase() : "mp4";
      if (["mp4", "mov", "mkv", "webm", "m4v", "avi"].indexOf(ext) < 0) ext = "mp4";
      var outName = "output." + ext;
      var mime = ext === "webm" ? "video/webm" : ext === "mkv" ? "video/x-matroska" : "video/mp4";
      var restore = h.busy(dlBtn, "Muting…");
      try {
        var blob = await runFFmpeg(h, st.file, function (inName) {
          return ["-i", inName, "-an", "-c:v", "copy", outName];
        }, outName, mime, prog,
          "The video codec may not be copyable into this container, or the file is too large for browser memory (best under ~200 MB).");
        h.download(blob, h.baseName(st.file.name) + "-muted." + ext);
        h.toast("Muted video downloaded (same format: ." + ext + ").");
      } finally { restore(); prog.hide(); }
    });
    root.append(
      h.note("Removes the audio track without re-encoding the video, so quality is identical and it's fast. " +
        "The output keeps the same file format as your input. " + FFMPEG_NOTE),
      prog.wrap, h.actions(dlBtn));
  });
})();
