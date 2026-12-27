(function () {
  let currentLang = localStorage.getItem("zerotrap_lang") || "en";
  let lastSpeechText = "";
  let lastLevel = "safe";
  let lastScanMode = null; // "text" | "file"
  let lastFileSnapshot = null; // { name, headerHex }

  const OFFICIAL_DOMAINS = [
    "sbi.co.in", "onlinesbi.sbi", "hdfcbank.com", "icicibank.com", "axisbank.com",
    "kotak.com", "pnbindia.in", "bankofbaroda.in", "paytm.com", "phonepe.com",
    "parivahan.gov.in", "uidai.gov.in", "incometax.gov.in", "cybercrime.gov.in",
    "india.gov.in", "play.google.com"
  ];

  const BRAND_WORDS = [
    "sbi", "yono", "hdfc", "icici", "axis", "kotak", "pnb",
    "paytm", "phonepe", "gpay", "parivahan", "echallan", "uidai", "aadhaar", "epfo"
  ];

  const SHORTENERS = [
    "bit.ly", "tinyurl.com", "cutt.ly", "rb.gy", "is.gd", "t.co", "shorturl.at", "tiny.cc", "ow.ly"
  ];

  const RISKY_TLDS = [
    ".xyz", ".top", ".click", ".tk", ".ml", ".ga", ".cf", ".vip", ".icu", ".buzz", ".work", ".loan", ".shop", ".club"
  ];

  function getT() {
    return window.ZEROTRAP_I18N[currentLang] || window.ZEROTRAP_I18N.en;
  }

  window.setLanguage = function (lang) {
    if (!window.ZEROTRAP_I18N[lang]) lang = "en";
    currentLang = lang;
    localStorage.setItem("zerotrap_lang", lang);
    document.documentElement.lang = lang;

    ["en", "hi", "mr"].forEach((code) => {
      const btn = document.getElementById("btn-" + code);
      if (btn) btn.classList.toggle("active", code === lang);
    });

    const t = getT();
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (t[key]) el.textContent = t[key];
    });

    const inputEl = document.getElementById("userInput");
    if (inputEl) inputEl.placeholder = t.placeholder;

    const footerEl = document.getElementById("footerText");
    if (footerEl) footerEl.innerHTML = t.footerHtml;

    if ("speechSynthesis" in window) window.speechSynthesis.cancel();

    if (lastScanMode === "text" && inputEl && inputEl.value.trim()) {
      window.analyzeText(true);
    } else if (lastScanMode === "file" && lastFileSnapshot) {
      evaluateFileSignature(lastFileSnapshot.name, lastFileSnapshot.headerHex, true);
    }
  };

  window.switchTab = function (mode) {
    document.getElementById("tab-msg").classList.toggle("active", mode === "msg");
    document.getElementById("tab-file").classList.toggle("active", mode === "file");
    document.getElementById("panel-msg").classList.toggle("active", mode === "msg");
    document.getElementById("panel-file").classList.toggle("active", mode === "file");
  };

  window.fillSample = function (type) {
    window.switchTab("msg");
    document.getElementById("userInput").value = getT().samples[type];
    window.analyzeText(false);
  };

  window.clearAll = function () {
    document.getElementById("userInput").value = "";
    const fileInput = document.getElementById("fileInput");
    if (fileInput) fileInput.value = "";
    document.getElementById("resultCard").classList.remove("show");
    lastScanMode = null;
    lastFileSnapshot = null;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  };

  window.analyzeText = function (silent) {
    const t = getT();
    const r = t.reasons;
    const raw = document.getElementById("userInput").value.trim();

    if (!raw) {
      if (!silent) alert(t.emptyAlert);
      return;
    }

    const text = raw.toLowerCase();
    let score = 0;
    const reasons = [];

    if (/\.(apk|xapk|apks|exe|scr|bat)\b/i.test(raw)) {
      score += 75;
      reasons.push(r.apk);
    }
    if (/\.(pdf|jpg|jpeg|png|mp4)\.(apk|exe)/i.test(raw)) {
      score += 25;
      reasons.push(r.doubleExt);
    }
    if (/(anydesk|teamviewer|quicksupport|rustdesk|airdroid)/i.test(raw)) {
      score += 55;
      reasons.push(r.remoteApp);
    }

    const urlMatches = raw.match(/(https?:\/\/[^\s]+|www\.[^\s]+|[a-z0-9.-]+\.(xyz|top|click|tk|ml|ga|cf|vip|icu|in|com|org|net)(\/[^\s]*)?)/gi) || [];
    urlMatches.forEach((u) => {
      const cleanUrl = u.toLowerCase().replace(/[),.!]+$/, "");
      const host = cleanUrl.replace(/^https?:\/\//, "").split("/")[0].replace(/^www\./, "");

      if (/^http:\/\//i.test(cleanUrl)) {
        score += 15;
        reasons.push(r.http(host));
      }
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
        score += 45;
        reasons.push(r.ip(host));
      }
      if (SHORTENERS.some((s) => host === s || host.endsWith("." + s))) {
        score += 30;
        reasons.push(r.shortener(host));
      }
      if (RISKY_TLDS.some((tld) => host.endsWith(tld))) {
        score += 35;
        reasons.push(r.riskyTld(host));
      }

      const isOfficial = OFFICIAL_DOMAINS.some((od) => host === od || host.endsWith("." + od));
      const mentionsBrand = BRAND_WORDS.some((b) => host.includes(b));
      if (mentionsBrand && !isOfficial) {
        score += 55;
        reasons.push(r.lookalike(host));
      }
    });

    const lureChecks = [
      { regex: /(kyc|pan update|account block|account suspend|yono block|reward point|cashback expire)/i, pts: 25, msg: r.lureKyc },
      { regex: /(challan|e-challan|rto fine|traffic fine|electricity bill|bijli|power disconnect|gas connection)/i, pts: 25, msg: r.lureBill },
      { regex: /(wedding|shaadi|lagnapatrika|invitation|nimantran|new year gift|free recharge|pm kisan|pm yojana|subsidy)/i, pts: 20, msg: r.lureGift },
      { regex: /(immediately|urgent|within 2 hours|tonight|aaj rat|aaj band|turant|verify now)/i, pts: 15, msg: r.lureUrgent },
      { regex: /(share otp|send otp|enter pin|upi pin|cvv)/i, pts: 40, msg: r.lureOtp }
    ];

    lureChecks.forEach((item) => {
      if (item.regex.test(text)) {
        score += item.pts;
        reasons.push(item.msg);
      }
    });

    if (score > 100) score = 100;
    if (reasons.length === 0) reasons.push(r.none);

    lastScanMode = "text";
    renderResult(score, reasons, silent);
  };

  window.inspectLocalFile = function (file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function (e) {
      const bytes = new Uint8Array(e.target.result);
      const hex = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, "0").toUpperCase())
        .join(" ");

      lastScanMode = "file";
      lastFileSnapshot = { name: file.name, headerHex: hex };
      evaluateFileSignature(file.name, hex, false);
    };
    reader.readAsArrayBuffer(file.slice(0, 16));
  };

  function evaluateFileSignature(fileName, headerHex, silent) {
    const t = getT();
    const r = t.reasons;
    const lower = fileName.toLowerCase();

    let score = 0;
    const reasons = [];

    const isApkName = /\.(apk|xapk|apks|exe|scr|bat)$/i.test(lower);
    const isDoubleExt = /\.(pdf|jpg|jpeg|png|mp4|doc|docx)\.(apk|xapk|exe)$/i.test(lower);
    const claimsMediaOrPdf = /\.(pdf|jpg|jpeg|png|webp|mp4)$/i.test(lower);

    const isZipOrApkHeader = headerHex.startsWith("50 4B 03 04");
    const isPdfHeader = headerHex.startsWith("25 50 44 46");
    const isJpgHeader = headerHex.startsWith("FF D8 FF");
    const isPngHeader = headerHex.startsWith("89 50 4E 47");

    if (isApkName) {
      score += 80;
      reasons.push(r.fileApkExt(fileName));
    }
    if (isDoubleExt) {
      score += 20;
      reasons.push(r.fileDoubleExt(fileName));
    }
    if (isZipOrApkHeader && claimsMediaOrPdf) {
      score += 85;
      reasons.push(r.fileZipSpoof(fileName));
    } else if (isZipOrApkHeader && isApkName) {
      reasons.push(r.fileZipHeader);
    }

    if (score === 0) {
      if (isPdfHeader) {
        reasons.push(r.fileSafeDoc(fileName, "PDF"));
      } else if (isJpgHeader) {
        reasons.push(r.fileSafeDoc(fileName, "JPEG Image"));
      } else if (isPngHeader) {
        reasons.push(r.fileSafeDoc(fileName, "PNG Image"));
      } else {
        reasons.push(r.fileUnknown(fileName));
      }
    }

    if (score > 100) score = 100;
    renderResult(score, reasons, silent);
  }

  function renderResult(score, reasons, silent) {
    const t = getT();
    const card = document.getElementById("resultCard");
    const badge = document.getElementById("riskBadge");
    const scoreEl = document.getElementById("riskScore");
    const verdictEl = document.getElementById("verdictText");
    const listEl = document.getElementById("reasonsList");
    const adviceEl = document.getElementById("actionAdvice");

    card.classList.remove("danger", "warn", "safe");
    listEl.innerHTML = "";

    if (score >= 55) {
      lastLevel = "danger";
      card.classList.add("danger");
      badge.textContent = t.badgeDanger;
      verdictEl.textContent = t.verdictDanger;
      adviceEl.textContent = t.adviceDanger;
      lastSpeechText = t.speechDanger;
    } else if (score >= 25) {
      lastLevel = "warn";
      card.classList.add("warn");
      badge.textContent = t.badgeWarn;
      verdictEl.textContent = t.verdictWarn;
      adviceEl.textContent = t.adviceWarn;
      lastSpeechText = t.speechWarn;
    } else {
      lastLevel = "safe";
      card.classList.add("safe");
      badge.textContent = t.badgeSafe;
      verdictEl.textContent = t.verdictSafe;
      adviceEl.textContent = t.adviceSafe;
      lastSpeechText = t.speechSafe;
    }

    scoreEl.textContent = t.scorePrefix + score + "/100";
    reasons.forEach((reasonText) => {
      const li = document.createElement("li");
      li.textContent = reasonText;
      listEl.appendChild(li);
    });

    card.classList.add("show");
    if (!silent) card.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  window.speakWarning = function () {
    if (!("speechSynthesis" in window)) {
      alert("Voice alert is not supported on this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const targetLang = getT().speechLang;
    const voices = window.speechSynthesis.getVoices();
    const utter = new SpeechSynthesisUtterance(lastSpeechText);

    const matchedVoice =
      voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(currentLang)) ||
      voices.find((v) => v.lang.toLowerCase() === "hi-in");

    if (matchedVoice) utter.voice = matchedVoice;
    utter.lang = matchedVoice ? matchedVoice.lang : targetLang;
    utter.rate = 0.94;
    window.speechSynthesis.speak(utter);
  };

  window.shareWhatsApp = function () {
    const t = getT();
    const siteUrl = window.location.href;
    const msg = (lastLevel === "danger" ? t.waDanger : t.waSafe) + siteUrl;
    window.open("https://wa.me/?text=" + encodeURIComponent(msg), "_blank");
  };

  window.setLanguage(currentLang);
})();
