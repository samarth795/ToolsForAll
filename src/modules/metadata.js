(function () {
  "use strict";
  var R = window.TFA.register;
  function fmtVal(v) {
    if (v == null) return "—";
    if (v instanceof Date) return v.toLocaleString("en-IN");
    if (Array.isArray(v)) return v.map(fmtVal).join(", ");
    if (typeof v === "object") { try { return JSON.stringify(v).slice(0, 200); } catch (e) { return String(v); } }
    return String(v);
  }
  function parseExif(h, file) {
    return h.loadScript(h.CDN.exifr).then(function () {
      return exifr.parse(file, { tiff: true, exif: true, gps: true, ifd1: true });
    });
  }
  var LABELS = { Make: "Camera make", Model: "Camera model", LensModel: "Lens", ISO: "ISO", ISOSpeedRatings: "ISO",
    FNumber: "Aperture (f-number)", ExposureTime: "Shutter speed (s)", FocalLength: "Focal length (mm)",
    DateTimeOriginal: "Date taken", CreateDate: "Date created", ModifyDate: "Date modified",
    ExifImageWidth: "Image width", ExifImageHeight: "Image height", ImageWidth: "Image width", ImageHeight: "Image height",
    Software: "Software", Artist: "Artist", Copyright: "Copyright", ImageDescription: "Description",
    latitude: "GPS latitude", longitude: "GPS longitude", GPSAltitude: "GPS altitude (m)",
    Flash: "Flash", WhiteBalance: "White balance", ExposureProgram: "Exposure program", MeteringMode: "Metering mode",
    Orientation: "Orientation", XResolution: "X resolution", YResolution: "Y resolution", ResolutionUnit: "Resolution unit" };
  function exifRows(data) {
    var keys = Object.keys(data).filter(function (k) { return k !== "thumbnail" && data[k] != null && typeof data[k] !== "object" || data[k] instanceof Date; });
    keys.sort(function (a, b) { return (LABELS[a] ? 0 : 1) - (LABELS[b] ? 0 : 1) || a.localeCompare(b); });
    return keys.map(function (k) {
      var v = data[k];
      if (k === "ExposureTime" && typeof v === "number" && v < 1 && v > 0) v = "1/" + Math.round(1 / v) + " s";
      else if (k === "FNumber") v = "f/" + v;
      else v = fmtVal(v);
      return [LABELS[k] || k, v];
    });
  }

  R("exif-viewer", function (root, h) {
    var out = h.resultBox();
    root.append(h.fileDrop({ label: "Drop a photo (JPG / HEIC / TIFF) to read its EXIF", accept: "image/*", onFiles: function (files) {
      var file = files[0];
      h.show(out, "<p class='note'>Reading metadata from " + h.esc(file.name) + "…</p>");
      return parseExif(h, file).then(function (data) {
        var base = h.statsRow([["File", file.name], ["Size", h.fmtBytes(file.size)], ["Type", file.type || "—"]]);
        if (!data || !Object.keys(data).length) {
          h.show(out, base + "<p>ℹ️ <strong>No EXIF metadata found</strong> in this image. That's common for screenshots, images downloaded from social media (they strip EXIF), or photos already cleaned with a metadata remover.</p>");
          return;
        }
        var rows = exifRows(data);
        h.show(out, base + "<p><strong>" + rows.length + " metadata fields</strong> found:</p>" + h.table(["Field", "Value"], rows) +
          (data.latitude != null ? "<p>📍 GPS present — this photo reveals where it was taken. Use the EXIF Remover before sharing publicly.</p>" : ""));
      }).catch(function (e) {
        h.show(out, "<p class='note'>⚠️ Could not read EXIF from this file (" + h.esc(e.message || e) + "). It may have no EXIF segment, or be a format without metadata.</p>");
      });
    } }), out, h.note("Read locally in your browser — the photo is never uploaded."));
  });

  R("gps-from-photo", function (root, h) {
    var out = h.resultBox();
    root.append(h.fileDrop({ label: "Drop a photo to extract its GPS location", accept: "image/*", onFiles: function (files) {
      var file = files[0];
      return h.loadScript(h.CDN.exifr).then(function () { return exifr.gps(file); }).then(function (gps) {
        if (!gps || gps.latitude == null) {
          h.show(out, "<p>ℹ️ <strong>No GPS coordinates</strong> in “" + h.esc(file.name) + "”. Location may have been off when the photo was taken, or the image was shared through an app (WhatsApp/Instagram strip GPS) or already cleaned.</p>");
          return;
        }
        var lat = gps.latitude, lon = gps.longitude;
        var osm = "https://www.openstreetmap.org/?mlat=" + lat + "&mlon=" + lon + "#map=16/" + lat + "/" + lon;
        var gmap = "https://www.google.com/maps?q=" + lat + "," + lon;
        h.show(out, h.statsRow([["Latitude", lat.toFixed(6)], ["Longitude", lon.toFixed(6)]]) +
          "<p>View on a map (opens in a new tab — only the coordinates are in the link):</p>" +
          "<p><a href='" + h.esc(osm) + "' target='_blank' rel='noopener'>🗺️ OpenStreetMap</a> &nbsp;·&nbsp; " +
          "<a href='" + h.esc(gmap) + "' target='_blank' rel='noopener'>📍 Google Maps</a></p>" +
          "<p class='note'>Coordinates: " + lat.toFixed(6) + ", " + lon.toFixed(6) + "</p>");
      }).catch(function (e) {
        h.show(out, "<p class='note'>⚠️ Could not read GPS from this file (" + h.esc(e.message || e) + ").</p>");
      });
    } }), out, h.note("Extracted locally. Nothing is uploaded; the map links only open if you click them."));
  });

  R("exif-remover", function (root, h) {
    var out = h.resultBox(); var loaded = null, beforeCount = null;
    root.append(h.fileDrop({ label: "Drop a photo to strip its metadata", accept: "image/*", onFiles: function (files) {
      var file = files[0];
      return Promise.all([
        h.loadImage(file),
        parseExif(h, file).then(function (d) { return d ? Object.keys(d).length : 0; }).catch(function () { return 0; })
      ]).then(function (res) {
        loaded = res[0]; beforeCount = res[1];
        h.show(out, h.statsRow([["File", file.name], ["Dimensions", loaded.w + "×" + loaded.h],
          ["Metadata fields found", beforeCount], ["Size", h.fmtBytes(file.size)]]) +
          "<p>" + (beforeCount ? "This photo carries metadata (possibly including GPS). Download a clean copy below." :
            "No EXIF found — the clean copy will still be a fresh re-encode with no metadata.") + "</p>");
      });
    } }),
    h.actions(h.btn("Download clean copy (metadata removed)", function () {
      if (!loaded) throw new Error("Choose a photo first.");
      var c = h.canvas(loaded.w, loaded.h), x = c.getContext("2d");
      x.drawImage(loaded.img, 0, 0);
      var isPng = /png/i.test(loaded.file.type);
      return h.canvasBlob(c, isPng ? "image/png" : "image/jpeg", 0.95).then(function (b) {
        h.download(b, h.baseName(loaded.file.name) + "-clean." + (isPng ? "png" : "jpg"));
        h.show(out, h.statsRow([["Metadata before", beforeCount == null ? "—" : beforeCount + " fields"],
          ["Metadata after", "0 fields"], ["Clean file size", h.fmtBytes(b.size)]]) +
          "<p>✅ Done — the downloaded copy was re-encoded from pixels only, so EXIF, GPS and camera info are gone. Verify it anytime with the EXIF Viewer.</p>");
      });
    })), out,
    h.note("Re-encoding strips all metadata. JPEG quality is kept high (95%); PNG stays lossless."));
  });

  R("edit-image-metadata", function (root, h) {
    var desc = h.input("text", "", "Image description");
    var artist = h.input("text", "", "Artist / photographer");
    var copyright = h.input("text", "", "e.g. © 2026 Your Name");
    var datetime = h.input("datetime-local", "");
    var removeGps = h.checkbox("Remove GPS location data", true);
    var out = h.resultBox(); var fileDataUrl = null, fileName = "photo.jpg";
    root.append(h.fileDrop({ label: "Drop a JPEG photo to edit its EXIF", accept: "image/jpeg,.jpg,.jpeg", onFiles: function (files) {
      var file = files[0]; fileName = file.name;
      if (!/jpe?g/i.test(file.type) && !/\.jpe?g$/i.test(file.name)) throw new Error("EXIF editing here supports JPEG only. For PNG/WebP, use the EXIF Remover to strip metadata.");
      return Promise.all([
        new Promise(function (resolve, reject) {
          var r = new FileReader();
          r.onload = function () { resolve(r.result); };
          r.onerror = function () { reject(new Error("Could not read the file.")); };
          r.readAsDataURL(file);
        }),
        h.loadScript(h.CDN.piexif)
      ]).then(function (res) {
        fileDataUrl = res[0];
        var exif = {};
        try { exif = piexif.load(fileDataUrl); } catch (e) { exif = {}; }
        var zeroth = exif["0th"] || {};
        desc.value = zeroth[piexif.ImageIFD.ImageDescription] || "";
        artist.value = zeroth[piexif.ImageIFD.Artist] || "";
        copyright.value = zeroth[piexif.ImageIFD.Copyright] || "";
        var hasGps = exif.GPS && Object.keys(exif.GPS).length > 0;
        h.show(out, "<p>Loaded <strong>" + h.esc(file.name) + "</strong>. Current values are filled in below — edit and download." +
          (hasGps ? " 📍 GPS data present." : " No GPS data found.") + "</p>");
      });
    } }),
    h.field("Description", desc), h.row(h.field("Artist", artist), h.field("Copyright", copyright)),
    h.field("Date/time taken (leave blank to keep)", datetime), removeGps.wrap,
    h.actions(h.btn("Save & download edited JPEG", function () {
      if (!fileDataUrl) throw new Error("Choose a JPEG photo first.");
      return h.loadScript(h.CDN.piexif).then(function () {
        var exif;
        try { exif = piexif.load(fileDataUrl); } catch (e) { exif = { "0th": {}, Exif: {}, GPS: {}, Interop: {}, "1st": {}, thumbnail: null }; }
        exif["0th"] = exif["0th"] || {}; exif.Exif = exif.Exif || {};
        function setOrDelete(tag, val) { if (val) exif["0th"][tag] = val; else delete exif["0th"][tag]; }
        setOrDelete(piexif.ImageIFD.ImageDescription, desc.value.trim());
        setOrDelete(piexif.ImageIFD.Artist, artist.value.trim());
        setOrDelete(piexif.ImageIFD.Copyright, copyright.value.trim());
        if (datetime.value) {
          var stamp = datetime.value.replace("T", " ").replace(/-/g, ":") + ":00";
          exif.Exif[piexif.ExifIFD.DateTimeOriginal] = stamp;
          exif["0th"][piexif.ImageIFD.DateTime] = stamp;
        }
        if (removeGps.input.checked) exif.GPS = {};
        var bytes = piexif.dump(exif);
        var newDataUrl = piexif.insert(bytes, fileDataUrl);
        var bin = atob(newDataUrl.split(",")[1]), arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        h.download(new Blob([arr], { type: "image/jpeg" }), h.baseName(fileName) + "-edited.jpg");
        h.toast("Edited JPEG downloaded.");
      });
    })), out,
    h.note("JPEG only (EXIF lives in JPEG/TIFF). The image pixels are untouched — only the metadata segment is rewritten, locally in your browser."));
  });

  /* ---------- PDF metadata ---------- */
  function pdfMetaTool(root, h, editable) {
    var out = h.resultBox(); var loaded = null; // {bytes, name, meta}
    var title = h.input("text", ""), author = h.input("text", ""), subject = h.input("text", "");
    var keywords = h.input("text", "", "comma, separated, keywords"), creator = h.input("text", ""), producer = h.input("text", "");
    root.append(h.fileDrop({ label: "Drop a PDF to " + (editable ? "edit" : "view") + " its metadata", accept: "application/pdf,.pdf", onFiles: function (files) {
      var file = files[0];
      return Promise.all([h.readBuffer(file), h.loadScript(h.CDN.pdfLib)]).then(function (res) {
        return PDFLib.PDFDocument.load(res[0], { ignoreEncryption: true }).then(function (doc) {
          loaded = { bytes: res[0], name: file.name, size: file.size };
          var meta = {
            Title: doc.getTitle(), Author: doc.getAuthor(), Subject: doc.getSubject(),
            Keywords: doc.getKeywords(), Creator: doc.getCreator(), Producer: doc.getProducer(),
            Created: doc.getCreationDate(), Modified: doc.getModificationDate(), Pages: doc.getPageCount()
          };
          title.value = meta.Title || ""; author.value = meta.Author || ""; subject.value = meta.Subject || "";
          keywords.value = meta.Keywords || ""; creator.value = meta.Creator || ""; producer.value = meta.Producer || "";
          var rows = Object.keys(meta).map(function (k) { return [k, fmtVal(meta[k])]; });
          h.show(out, h.statsRow([["File", file.name], ["Size", h.fmtBytes(file.size)], ["Pages", meta.Pages]]) +
            h.table(["Field", "Value"], rows));
        });
      }).catch(function (e) {
        h.show(out, "<p class='note'>⚠️ Could not read this PDF (" + h.esc(e.message || e) + "). It may be corrupted or password-protected.</p>");
      });
    } }), out);
    if (editable) {
      root.append(h.row(h.field("Title", title), h.field("Author", author)),
        h.row(h.field("Subject", subject), h.field("Keywords", keywords)),
        h.row(h.field("Creator", creator), h.field("Producer", producer)),
        h.actions(
          h.btn("Save metadata & download PDF", function () {
            if (!loaded) throw new Error("Choose a PDF first.");
            return PDFLib.PDFDocument.load(loaded.bytes, { ignoreEncryption: true }).then(function (doc) {
              doc.setTitle(title.value); doc.setAuthor(author.value); doc.setSubject(subject.value);
              doc.setKeywords(keywords.value.split(",").map(function (s) { return s.trim(); }).filter(Boolean));
              doc.setCreator(creator.value); doc.setProducer(producer.value);
              doc.setModificationDate(new Date());
              return doc.save();
            }).then(function (bytes) {
              h.download(new Blob([bytes], { type: "application/pdf" }), h.baseName(loaded.name) + "-metadata.pdf");
              h.toast("PDF downloaded with updated metadata.");
            });
          }),
          h.btn("Clear all metadata & download", function () {
            if (!loaded) throw new Error("Choose a PDF first.");
            title.value = author.value = subject.value = keywords.value = creator.value = producer.value = "";
            return PDFLib.PDFDocument.load(loaded.bytes, { ignoreEncryption: true }).then(function (doc) {
              doc.setTitle(""); doc.setAuthor(""); doc.setSubject(""); doc.setKeywords([]);
              doc.setCreator(""); doc.setProducer("");
              return doc.save();
            }).then(function (bytes) {
              h.download(new Blob([bytes], { type: "application/pdf" }), h.baseName(loaded.name) + "-clean.pdf");
              h.toast("Metadata cleared — clean PDF downloaded.");
            });
          }, "ghost")
        ),
        h.note("Useful before sharing: remove author names, software info and titles that reveal more than you intend. Processed locally."));
    } else {
      root.appendChild(h.note("Read locally in your browser. To change or remove these fields, use the PDF Metadata Editor."));
    }
  }
  R("pdf-metadata", function (root, h) { pdfMetaTool(root, h, false); });
  R("pdf-metadata-editor", function (root, h) { pdfMetaTool(root, h, true); });

  /* ---------- File checksum ---------- */
  R("file-checksum", function (root, h) {
    var expected = h.input("text", "", "Paste expected hash to compare (optional)");
    var out = h.resultBox(); var hashes = {};
    function hex(buf) {
      return Array.prototype.map.call(new Uint8Array(buf), function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    }
    function render(file) {
      var exp = expected.value.trim().toLowerCase();
      var match = "";
      if (exp) {
        var which = Object.keys(hashes).filter(function (k) { return hashes[k] === exp; })[0];
        match = which ? "<p style='font-size:17px'>✅ <strong>Match!</strong> The expected hash equals the " + which + " checksum — file is intact.</p>"
          : "<p style='font-size:17px'>❌ <strong>No match.</strong> The file does not match the expected hash — it may be corrupted or a different file.</p>";
      }
      h.show(out, h.statsRow([["File", file.name], ["Size", h.fmtBytes(file.size)]]) +
        h.table(["Algorithm", "Checksum"], Object.keys(hashes).map(function (k) { return [k, hashes[k]]; })) + match);
    }
    var currentFile = null;
    root.append(h.fileDrop({ label: "Drop any file to compute its checksum", onFiles: function (files) {
      currentFile = files[0];
      h.show(out, "<p class='note'>Hashing " + h.esc(currentFile.name) + "…</p>");
      return h.readBuffer(currentFile).then(function (buf) {
        return Promise.all([
          crypto.subtle.digest("SHA-256", buf),
          crypto.subtle.digest("SHA-1", buf),
          crypto.subtle.digest("SHA-512", buf)
        ]);
      }).then(function (digests) {
        hashes = { "SHA-256": hex(digests[0]), "SHA-1": hex(digests[1]), "SHA-512": hex(digests[2]) };
        render(currentFile);
      });
    } }),
    h.field("Expected hash (to verify a download)", expected),
    h.actions(h.copyBtn(function () { if (!hashes["SHA-256"]) throw new Error("Hash a file first."); return hashes["SHA-256"]; }, "Copy SHA-256")),
    out,
    h.note("Computed with Web Crypto in your browser — the file never leaves your device. MD5 is intentionally not offered (broken for security; SHA-256 is the standard for verifying downloads)."));
    expected.addEventListener("input", function () { if (currentFile && hashes["SHA-256"]) render(currentFile); });
  });
})();
