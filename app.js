(function () {
  "use strict";

  var BACKEND = "wss://planning-poker-backend-ymq7.onrender.com/ws";
  var ROOM_RE = /^[a-z0-9]{4,32}(-[a-z0-9]{4,32})*$/;
  var DRINK_NAMES = {
    clean: ["The Velvet Pour", "The Golden Measure", "The House Neat"],
    chaotic: ["The Goblin's Breakfast", "The Regret Tornado", "The Fermented Hat"],
    water: ["The Honest Water"]
  };
  var SLOW_MS = 3000, TIMEOUT_MS = 20000;
  var MARK = "poker-was-in-room";

  var $ = function (id) { return document.getElementById(id); };
  var views = { landing: $("landing"), connecting: $("connecting"), room: $("room") };

  var session = null; // { roomId, name, ws, token, welcomed, userId, hostId, users, timers, leaving }
  var counter = 0;
  var ticketLabel = "";
  var soundEnabled = false, soundTimer = null, soundSequence = 0;

  function show(view) {
    Object.keys(views).forEach(function (k) { views[k].hidden = k !== view; });
    var h = view === "landing" ? $("landing-h") : view === "connecting" ? $("connecting-h") : $("room-h");
    h.focus();
    $("topbar-label").textContent = view === "room" && session ? "Room " + session.roomId : "Room lobby";
  }

  function newRoomId() {
    var chars = "abcdefghijklmnopqrstuvwxyz0123456789";
    var buf = new Uint8Array(8);
    crypto.getRandomValues(buf);
    var s = "";
    for (var i = 0; i < 8; i++) {
      if (i === 4) s += "-";
      s += chars[buf[i] % chars.length];
    }
    return s;
  }

  function parseRoom(input) {
    var v = input.trim();
    var m = v.match(/[?&]room=([^&#\s]+)/i);
    if (m) { try { v = decodeURIComponent(m[1]); } catch (e) { v = m[1]; } }
    v = v.trim().toLowerCase();
    return v.length <= 128 && ROOM_RE.test(v) ? v : null;
  }

  function shareLink(roomId) {
    if (location.protocol === "file:") return "";
    return location.origin + location.pathname + "?room=" + encodeURIComponent(roomId);
  }

  function clearQr() {
    $("qr-panel").hidden = true;
    $("qr-btn").setAttribute("aria-expanded", "false");
    $("qr-btn").textContent = "Show QR code";
    $("qr-message").textContent = "";
    $("qr-image").replaceChildren();
  }

  function showQr(link) {
    $("qr-panel").hidden = false;
    $("qr-btn").setAttribute("aria-expanded", "true");
    $("qr-btn").textContent = "Hide QR code";
    try {
      if (!link) throw new Error("An HTTP(S) invite link is unavailable.");
      var code = qrcode(0, "M");
      code.addData(link, "Byte");
      code.make();
      var size = code.getModuleCount(), margin = 4;
      var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 " + (size + margin * 2) + " " + (size + margin * 2));
      svg.setAttribute("class", "qr-image");
      svg.setAttribute("role", "img");
      svg.setAttribute("aria-label", "QR code for the room invite link");
      var path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      var modules = "";
      for (var y = 0; y < size; y++) {
        for (var x = 0; x < size; x++) {
          if (code.isDark(y, x)) modules += "M" + (x + margin) + " " + (y + margin) + "h1v1h-1z";
        }
      }
      path.setAttribute("d", modules);
      path.setAttribute("fill", "#000");
      svg.appendChild(path);
      $("qr-image").replaceChildren(svg);
      $("qr-message").textContent = "Scan with a phone to open this room's invite.";
    } catch (error) {
      console.error("Could not display the room QR code:", error);
      $("qr-image").replaceChildren();
      $("qr-message").textContent = "Couldn't display the QR code. Share the invite link or room code instead.";
    }
  }

  function setFieldError(inputId, msg) {
    var input = $(inputId), err = $(inputId + "-error");
    err.textContent = msg || "";
    if (msg) input.setAttribute("aria-invalid", "true"); else input.removeAttribute("aria-invalid");
  }

  function validName() {
    var name = $("name").value.trim();
    if (!name) { setFieldError("name", "Enter a display name."); return null; }
    if (name.length > 32) { setFieldError("name", "Display name must be 32 characters or fewer (currently " + name.length + ")."); return null; }
    setFieldError("name", "");
    return name;
  }

  function clearTimers(s) {
    if (s && s.timers) { s.timers.forEach(clearTimeout); s.timers = []; }
  }

  function stopSound() {
    soundSequence++;
    if (soundTimer) clearTimeout(soundTimer);
    soundTimer = null;
    var audio = $("reaction-audio");
    audio.pause();
    audio.currentTime = 0;
  }

  function playSound(source) {
    if (!soundEnabled) return;
    stopSound();
    var audio = $("reaction-audio");
    var sequence = soundSequence;
    audio.src = source;
    audio.volume = 0.25;
    function failed(error) {
      if (sequence !== soundSequence) return;
      stopSound();
      console.error("Could not play the reaction sound:", error);
      soundEnabled = false;
      $("sound-btn").setAttribute("aria-pressed", "false");
      $("sound-status").textContent = "Couldn't play sound. Turn sound effects on to try again.";
    }
    soundTimer = setTimeout(function () {
      failed(new Error("Timed out loading the reaction sound."));
    }, 2000);
    audio.play().then(function () {
      if (sequence !== soundSequence) return;
      clearTimeout(soundTimer);
      soundTimer = setTimeout(stopSound, 2400);
      $("sound-status").textContent = "Sound effects are on for this page.";
    }).catch(failed);
  }

  function hideCelebration(s) {
    if (s && s.celebrationTimer) {
      clearTimeout(s.celebrationTimer);
      s.celebrationTimer = null;
    }
    $("celebration").hidden = true;
    $("celebration-value").textContent = "";
    $("disagreement").hidden = true;
  }

  function clearCelebration(s) {
    hideCelebration(s);
    stopSound();
  }

  function closeSocket(s) {
    if (!s) return;
    clearTimers(s);
    clearCelebration(s);
    s.leaving = true;
    if (s.ws) {
      s.ws.onopen = s.ws.onmessage = s.ws.onerror = s.ws.onclose = null;
      try { s.ws.close(); } catch (e) { /* already closed */ }
    }
  }

  function wasInRoom(roomId) {
    try { return sessionStorage.getItem(MARK) === roomId; } catch (e) { return false; }
  }
  function setMark(roomId) {
    try { if (roomId) sessionStorage.setItem(MARK, roomId); else sessionStorage.removeItem(MARK); } catch (e) { /* storage unavailable */ }
  }

  function showLanding(notice, noticeBad) {
    closeSocket(session);
    session = null;
    clearQr();
    history.replaceState(null, "", location.pathname);
    var n = $("landing-notice");
    n.textContent = notice || "";
    n.hidden = !notice;
    n.className = "notice" + (noticeBad ? " bad" : "");
    n.setAttribute("role", noticeBad ? "alert" : "status");
    $("create-btn").disabled = false;
    $("join-btn").disabled = false;
    $("ticket-label-field").hidden = true;
    show("landing");
  }

  function connect(roomId, name, isRejoin) {
    closeSocket(session);
    if (!isRejoin) ticketLabel = "";
    var s = session = {
      roomId: roomId, name: name, token: ++counter, welcomed: false, userId: null, hostId: null,
      users: [], revealed: false, votes: null, selectedValue: null, confirmedValue: null, pendingValue: null,
      timers: [], celebrationRevealed: null, celebrationTimer: null, drinkOutcome: null,
      nextWobble: false, wobbleRound: false, leaving: false
    };
    $("create-btn").disabled = true;
    $("join-btn").disabled = true;
    $("connecting-msg").textContent = "Opening a connection to the room.";
    $("room-notice").hidden = true;
    if (isRejoin) { renderRoomHeader(); }
    show("connecting");

    s.timers.push(setTimeout(function () {
      if (session === s && !s.welcomed) $("connecting-msg").textContent = "Still connecting. The service may be waking up, which can take up to 20 seconds.";
    }, SLOW_MS));
    s.timers.push(setTimeout(function () {
      if (session === s && !s.welcomed) failConnect(s, "Timed out waiting for the service to respond.");
    }, TIMEOUT_MS));

    var ws;
    try {
      ws = new WebSocket(BACKEND + "?room=" + encodeURIComponent(roomId) + "&name=" + encodeURIComponent(name));
    } catch (e) {
      failConnect(s, "Could not open a connection.");
      return;
    }
    s.ws = ws;
    ws.onmessage = function (ev) { if (session === s) onMessage(s, ev.data); };
    ws.onclose = function (ev) { if (session === s) onClose(s, ev); };
    ws.onerror = function () { /* onclose follows with the outcome */ };
  }

  function failConnect(s, reason) {
    if (session !== s) return;
    var msg = "Couldn't connect to room " + s.roomId + ". " + reason +
      " Check your display name and room code, make sure the room isn't full, then try again. If the service has been idle it may need a moment to wake up.";
    var name = s.name, roomId = s.roomId;
    showLanding(msg, true);
    $("name").value = name;
    $("code").value = roomId;
  }

  function onMessage(s, data) {
    var msg;
    try { msg = JSON.parse(data); } catch (e) { return; }
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "welcome") {
      s.userId = msg.userId;
    } else if (msg.type === "state") {
      if (!s.welcomed) enterRoom(s);
      var prev = s.users;
      var wasRevealed = s.revealed;
      s.hostId = msg.hostId;
      var nextUsers = Array.isArray(msg.users) ? msg.users : [];
      var sameParticipants = prev.length === nextUsers.length && prev.every(function (u) {
        return nextUsers.some(function (next) { return next.id === u.id; });
      });
      var resetDetected = msg.revealed !== true && sameParticipants &&
        prev.some(function (u) { return u.hasVoted; }) &&
        !nextUsers.some(function (u) { return u.hasVoted; });
      if (msg.revealed === true && !wasRevealed) {
        s.nextWobble = disagreedWithOthers(s.userId, nextUsers, msg.votes);
        s.wobbleRound = false;
      } else if (msg.revealed !== true && wasRevealed) {
        s.wobbleRound = s.nextWobble;
        s.nextWobble = false;
      } else if (resetDetected) {
        s.wobbleRound = false;
      }
      s.users = nextUsers;
      s.revealed = msg.revealed === true;
      s.votes = s.revealed && msg.votes && typeof msg.votes === "object" && !Array.isArray(msg.votes) ? msg.votes : null;
      if (!s.revealed) {
        s.drinkOutcome = null;
      }
      if (resetDetected) {
        s.selectedValue = null;
        s.confirmedValue = null;
        s.pendingValue = null;
      }
      reconcileVote(s);
      handleReveal(s, msg);
      renderRoster(prev);
      renderVoting();
      renderDrinkOutcome(s);
      var current = currentUser(s);
      $("vote-status").textContent = s.revealed ? "Estimates revealed. Voting is locked until the next round." :
        current && current.hasVoted ? "Your latest submitted choice is private until reveal. You can change it before reveal." : "";
    } else if (msg.type === "error") {
      if (s.pendingValue !== null) {
        s.pendingValue = null;
        s.selectedValue = s.confirmedValue;
      }
      $("vote-status").textContent = typeof msg.message === "string" ? msg.message : "The service reported an error.";
      renderVoting();
    }
  }

  function currentUser(s) {
    if (!s) return null;
    return s.users.find(function (u) { return u.id === s.userId; }) || null;
  }

  function reconcileVote(s) {
    var user = currentUser(s);
    if (s.revealed) {
      s.pendingValue = null;
      s.confirmedValue = user && s.votes && typeof s.votes[s.userId] === "string" ? s.votes[s.userId] : null;
      s.selectedValue = s.confirmedValue;
    } else if (s.pendingValue !== null && user && user.hasVoted) {
      s.confirmedValue = s.pendingValue;
      s.selectedValue = s.pendingValue;
      s.pendingValue = null;
    } else if (s.pendingValue === null && (!user || !user.hasVoted) && s.confirmedValue !== null) {
      s.confirmedValue = null;
      s.selectedValue = null;
    }
  }

  function connected(s) {
    return !!(s && s.welcomed && s.ws && s.ws.readyState === WebSocket.OPEN);
  }

  function sendMessage(type, value) {
    var s = session;
    if (!connected(s)) {
      $("vote-status").textContent = "You are not connected. Rejoin the room before sending an estimate.";
      renderVoting();
      return false;
    }
    var message = { type: type };
    if (value !== undefined) message.value = value;
    try {
      s.ws.send(JSON.stringify(message));
      return true;
    } catch (e) {
      $("vote-status").textContent = "The action could not be sent. Check your connection and try again.";
      renderVoting();
      return false;
    }
  }

  function enterRoom(s) {
    s.welcomed = true;
    clearTimers(s);
    setMark(s.roomId);
    history.replaceState(null, "", "?room=" + encodeURIComponent(s.roomId));
    $("create-btn").disabled = false;
    $("join-btn").disabled = false;
    renderRoomHeader();
    $("room-notice").hidden = true;
    $("rejoin-btn").hidden = true;
    $("roster-panel").hidden = false;
    setStatus(true, "Connected as " + s.name);
    show("room");
  }

  function onClose(s, ev) {
    if (s.leaving) return;
    clearTimers(s);
    clearCelebration(s);
    if (!s.welcomed) {
      failConnect(s, "The connection was refused or closed" + (ev && ev.code ? " (code " + ev.code + ")." : "."));
      return;
    }
    var shutdown = ev && ev.code === 1001;
    s.ws = null;
    s.users = [];
    s.hostId = null;
    s.revealed = false;
    s.votes = null;
    s.selectedValue = null;
    s.confirmedValue = null;
    s.pendingValue = null;
    s.drinkOutcome = null;
    renderRoster([]);
    renderVoting();
    renderDrinkOutcome(s);
    $("roster-panel").hidden = true;
    setStatus(false, "Disconnected");
    showRoomNotice((shutdown ? "The service is restarting. " : "You were disconnected. ") +
      "Your previous vote was not retained. Rejoining starts a new session: you go to the back of the participant list and only become host if the room is empty.");
    $("rejoin-btn").hidden = false;
    $("rejoin-btn").focus();
  }

  function setStatus(ok, text) {
    $("status").className = "status" + (ok ? "" : " off");
    $("status-text").textContent = text;
  }

  function showRoomNotice(text) {
    var n = $("room-notice");
    n.textContent = "";
    var p = document.createElement("p");
    p.textContent = text;
    n.appendChild(p);
    n.hidden = false;
  }

  function numericDeck() {
    return Array.from(document.querySelectorAll(".vote-card")).map(function (card) {
      return card.getAttribute("data-value");
    }).filter(function (value) { return /^\d+$/.test(value); });
  }

  function disagreedWithOthers(userId, users, votes) {
    if (!votes || typeof votes !== "object" || Array.isArray(votes)) return false;
    var deck = numericDeck();
    var own = typeof votes[userId] === "string" ? deck.indexOf(votes[userId].trim()) : -1;
    if (own < 0 || !users.some(function (user) { return user.id === userId; })) return false;
    var others = users.filter(function (user) {
      return user.id !== userId && typeof votes[user.id] === "string" &&
        deck.indexOf(votes[user.id].trim()) !== -1;
    }).map(function (user) { return deck.indexOf(votes[user.id].trim()); });
    return others.length > 0 && others.every(function (index) { return Math.abs(index - own) >= 2; });
  }

  function unanimousNumericVote(msg) {
    if (msg.revealed !== true || !Array.isArray(msg.users) || msg.users.length < 2) return null;
    var votes = msg.votes;
    if (!votes || typeof votes !== "object" || Array.isArray(votes)) return null;
    var ids = {};
    var value = null;
    for (var i = 0; i < msg.users.length; i++) {
      var user = msg.users[i];
      if (!user || typeof user.id !== "string" || !user.id || ids[user.id] || user.hasVoted !== true ||
          !Object.prototype.hasOwnProperty.call(votes, user.id) || typeof votes[user.id] !== "string") return null;
      ids[user.id] = true;
      var raw = votes[user.id].trim();
      if (!/^\d+(?:\.\d+)?$/.test(raw)) return null;
      var numeric = Number(raw);
      if (!Number.isFinite(numeric)) return null;
      if (value === null) value = { numeric: numeric, display: raw };
      else if (value.numeric !== numeric) return null;
    }
    var voteIds = Object.keys(votes);
    if (voteIds.length !== msg.users.length) return null;
    for (var j = 0; j < voteIds.length; j++) {
      if (!ids[voteIds[j]]) return null;
    }
    return value && value.display;
  }

  function showCelebration(s, value) {
    clearCelebration(s);
    $("celebration-value").textContent = value;
    $("celebration").hidden = false;
    playSound("celebration.mp3");
    s.celebrationTimer = setTimeout(function () {
      if (session === s) hideCelebration(s);
    }, 2400);
  }

  function showDisagreement(s) {
    clearCelebration(s);
    $("disagreement").hidden = false;
    playSound("disagreement.wav");
    s.celebrationTimer = setTimeout(function () {
      if (session === s) hideCelebration(s);
    }, 2400);
  }

  function handleReveal(s, msg) {
    var revealed = msg.revealed === true;
    if (s.celebrationRevealed === null) {
      s.celebrationRevealed = revealed;
      if (!revealed) clearCelebration(s);
      return;
    }
    if (!revealed) {
      if (s.celebrationRevealed) clearCelebration(s);
      s.celebrationRevealed = false;
      return;
    }
    if (!s.celebrationRevealed) {
      var value = unanimousNumericVote(msg);
      if (value !== null) showCelebration(s, value);
      else if (drinkOutcomeType(s.votes) === "chaotic") showDisagreement(s);
    }
    s.celebrationRevealed = true;
  }

  function renderRoomHeader() {
    if (!session) return;
    clearQr();
    $("room-code").textContent = session.roomId;
    var link = shareLink(session.roomId);
    $("room-link").textContent = link || "Links need the page to be served over http(s). Share the room code instead.";
    $("copy-btn").hidden = !link;
    $("copy-msg").textContent = "";
  }

  // Roster entries are keyed by id; duplicate display names get a stable suffix based on join order.
  function labels(users) {
    var seen = Object.create(null), out = Object.create(null), used = Object.create(null);
    users.forEach(function (u) {
      seen[u.name] = (seen[u.name] || 0) + 1;
      used[u.name] = true;
    });
    var idx = Object.create(null);
    users.forEach(function (u) {
      if (seen[u.name] > 1) {
        var label;
        do {
          idx[u.name] = (idx[u.name] || 0) + 1;
          label = u.name + " (" + idx[u.name] + ")";
        } while (used[label]);
        used[label] = true;
        out[u.id] = label;
      } else out[u.id] = u.name;
    });
    return out;
  }

  function renderRoster(prev) {
    var s = session;
    if (!s) return;
    var names = labels(s.users);
    var list = $("roster");
    list.textContent = "";
    // Seats fill the lower edge of the table first so the participant's own seat sits front and centre.
    var total = s.users.length, topCount = Math.floor(total / 2), bottomCount = total - topCount;
    s.users.forEach(function (u, i) {
      var li = document.createElement("li");
      var onTop = i < topCount;
      var inRow = onTop ? topCount : bottomCount;
      var pos = onTop ? i : i - topCount;
      li.className = "seat " + (onTop ? "seat-top" : "seat-bottom") + (u.id === s.userId ? " you" : "") + (u.id === s.hostId ? " host" : "");
      li.style.setProperty("--x", ((pos + 0.5) / inRow * 100).toFixed(2) + "%");
      li.style.setProperty("--m", inRow);
      var av = document.createElement("span");
      av.className = "avatar";
      av.setAttribute("aria-hidden", "true");
      av.textContent = String(i + 1).padStart(2, "0");
      var info = document.createElement("span");
      info.className = "seat-info";
      var nm = document.createElement("span");
      nm.textContent = u.id === s.userId ? "You" : String(names[u.id]);
      nm.className = "seat-name";
      info.appendChild(nm);
      if (u.id === s.hostId) {
        var hostSr = document.createElement("span");
        hostSr.className = "sr";
        hostSr.textContent = " (host)";
        info.appendChild(hostSr);
      }
      var voteValue = s.revealed && s.votes && Object.prototype.hasOwnProperty.call(s.votes, u.id) ? String(s.votes[u.id]) : null;
      var state = document.createElement("span");
      state.className = "participant-state";
      state.textContent = s.revealed ? (voteValue !== null ? "Estimate " + voteValue : "No vote") : (u.hasVoted ? "Voted" : "Thinking");
      var text = document.createElement("span");
      text.className = "seat-text";
      text.appendChild(info);
      text.appendChild(state);
      li.appendChild(av);
      li.appendChild(text);
      list.appendChild(li);
    });
    $("count").textContent = s.users.length;
    // Too many or too long names would collide around the table, so fall back to a stacked list.
    var dense = s.users.length > 6 || s.users.some(function (u) { return Array.from(String(names[u.id])).length > 14; });
    $("roster-panel").classList.toggle("dense", dense);

    var live = [];
    var prevIds = {}, nowIds = {};
    (prev || []).forEach(function (u) { prevIds[u.id] = u; });
    s.users.forEach(function (u) { nowIds[u.id] = u; });
    if (prev && prev.length) {
      s.users.forEach(function (u) { if (!prevIds[u.id]) live.push(u.name + " joined."); });
      prev.forEach(function (u) { if (!nowIds[u.id]) live.push(u.name + " left."); });
    }
    if (s.hostId && s.hostId !== s._lastHost && s._lastHost) {
      var h = nowIds[s.hostId];
      if (h) live.push(h.name + " is now the host.");
    }
    s._lastHost = s.hostId;
    $("roster-live").textContent = live.join(" ");
  }

  function renderVoting() {
    var s = session;
    var online = connected(s);
    var user = currentUser(s);
    var isHost = !!(s && s.hostId && s.hostId === s.userId);
    var hasVotes = !!(s && s.users.some(function (u) { return u.hasVoted; }));
    var wobble = !!(online && s && s.wobbleRound && !s.revealed && user && !user.hasVoted);
    $("wobble-notice").hidden = !wobble;
    $("vote-options").classList.toggle("is-wobbly", wobble);
    var waiting = $("waiting-state");
    var waitingText = "";
    if (online && s && !s.revealed) {
      var names = labels(s.users);
      var outstanding = s.users.filter(function (u) { return !u.hasVoted; });
      if (outstanding.length) {
        var waitingNames = outstanding.map(function (u) {
          return u.id === s.userId ? "you" : names[u.id];
        });
        if (outstanding.length === 1 && outstanding[0].id === s.userId) {
          waitingText = "The table is still being set. Waiting for you to place your estimate.";
        } else {
          var visibleNames = waitingNames.slice(0, 5);
          if (waitingNames.length > 5) {
            visibleNames.push("and " + (waitingNames.length - 5) + " more");
          }
          var last = visibleNames.pop();
          var list = visibleNames.length ? visibleNames.join(", ") + " and " + last : last;
          waitingText = "The table is still being set. Waiting on " + list + " to place an estimate.";
        }
      }
    }
    if (waiting.textContent !== waitingText) waiting.textContent = waitingText;
    waiting.hidden = !waitingText;
    var buttons = document.querySelectorAll(".vote-card");
    buttons.forEach(function (button) {
      var value = button.getAttribute("data-value");
      button.setAttribute("aria-pressed", String(!!(s && s.selectedValue === value)));
      button.disabled = !online || !s || s.revealed || s.pendingValue !== null;
    });
    var labelField = $("ticket-label-field");
    var labelInput = $("ticket-label");
    labelField.hidden = !isHost;
    if (isHost && document.activeElement !== labelInput && labelInput.value !== ticketLabel) {
      labelInput.value = ticketLabel;
    }
    $("submit-vote-btn").disabled = !online || !s || s.revealed || s.pendingValue !== null ||
      !s.selectedValue || !(user && (user.hasVoted || s.selectedValue !== null));
    $("host-controls").hidden = !isHost;
    $("reveal-btn").disabled = !online || !s || s.revealed;
    $("reset-btn").disabled = !online || !s || (!s.revealed && !hasVotes);
    renderProgress(s, online);
    $("round-status").textContent = !online ? "Waiting for connection" :
      s.revealed ? "Estimates revealed" : (hasVotes ? "Estimates are being gathered" : "Waiting for estimates");
  }

  function renderProgress(s, online) {
    var users = online && s ? s.users : [];
    var voted = users.filter(function (u) { return u.hasVoted; }).length;
    $("progress-voted").textContent = voted;
    $("progress-total").textContent = users.length;
    var bar = $("progress-bar");
    bar.textContent = "";
    users.forEach(function (u) {
      var seg = document.createElement("span");
      if (u.hasVoted) seg.className = "on";
      bar.appendChild(seg);
    });
    var text = "";
    if (users.length) {
      var names = labels(users);
      var waiting = users.filter(function (u) { return !u.hasVoted; }).map(function (u) { return u.id === s.userId ? "you" : names[u.id]; });
      if (s.revealed) text = voted ? "Estimates revealed." : "Estimates revealed. No estimates were submitted this round.";
      else if (!waiting.length) text = "Everyone has voted.";
      else if (waiting.length > 3) text = "Waiting on " + waiting.length + " participants.";
      else text = "Waiting on " + waiting.join(waiting.length > 2 ? ", " : " and ") + ".";
    }
    $("progress-text").textContent = text;
  }

  function drinkOutcomeType(votes) {
    var ids = Object.keys(votes || {});
    if (!ids.length) return "none";
    var deck = numericDeck();
    var indexes = [];
    for (var i = 0; i < ids.length; i++) {
      var raw = typeof votes[ids[i]] === "string" ? votes[ids[i]].trim() : "";
      if (raw === "?") return "water";
      var index = deck.indexOf(raw);
      if (index === -1) return "water";
      indexes.push(index);
    }
    var min = Math.min.apply(Math, indexes);
    var max = Math.max.apply(Math, indexes);
    return max - min <= 1 ? "clean" : "chaotic";
  }

  function drinkName(s, type) {
    if (s.drinkOutcome && s.drinkOutcome.type === type) return s.drinkOutcome.name;
    var choices = DRINK_NAMES[type];
    var name = choices[Math.floor(Math.random() * choices.length)];
    s.drinkOutcome = { type: type, name: name };
    return name;
  }

  function renderDrinkOutcome(s) {
    var revealed = s && s.revealed;
    var type = revealed ? drinkOutcomeType(s.votes) : "none";
    var outcome = $("drink-outcome");
    var art = {
      clean: $("drink-clean-art"),
      chaotic: $("drink-chaotic-art"),
      water: $("drink-water-art")
    };
    outcome.hidden = type === "none";
    Object.keys(art).forEach(function (key) {
      if (key === type) art[key].removeAttribute("hidden");
      else art[key].setAttribute("hidden", "");
    });
    var unvoted = revealed ? s.users.filter(function (u) { return !u.hasVoted; }).length : 0;
    $("reveal-unvoted").textContent = unvoted ? unvoted + (unvoted === 1 ? " participant has" : " participants have") + " not voted." : "";
    if (type === "none" && s) s.drinkOutcome = null;
    if (type === "none") return;

    var name = drinkName(s, type);
    var messages = {
      clean: "A clean pour: the table landed together.",
      chaotic: "A chaotic cocktail: these estimates are all over the place.",
      water: "A glass of water: at least one estimate was unknown."
    };
    $("drink-outcome-name").textContent = name;
    $("drink-outcome-message").textContent = messages[type];
  }

  function submitJoin(roomId) {
    var name = validName();
    var ok = !!name;
    if (roomId === undefined) {
      var raw = $("code").value;
      roomId = parseRoom(raw);
      if (!roomId) {
        setFieldError("code", raw.trim() ? "That isn't a valid room code. Use 4 to 32 lowercase letters or digits, optionally in dash-separated groups, like xk29-4plm." : "Enter a room code or paste a room link.");
        ok = false;
      } else setFieldError("code", "");
    }
    if (!ok) { (name ? $("code") : $("name")).focus(); return; }
    connect(roomId, name, false);
  }

  $("create-btn").addEventListener("click", function () {
    setFieldError("code", "");
    var name = validName();
    if (!name) { $("name").focus(); return; }
    connect(newRoomId(), name, false);
  });
  $("landing-form").addEventListener("submit", function (e) {
    e.preventDefault();
    if ($("create-btn").disabled) return;
    if (!$("code").value.trim() && document.activeElement === $("name")) { $("create-btn").click(); return; }
    submitJoin();
  });
  $("cancel-btn").addEventListener("click", function () { ticketLabel = ""; showLanding(); });
  $("leave-btn").addEventListener("click", function () { ticketLabel = ""; setMark(null); showLanding("You left the room."); });
  $("rejoin-btn").addEventListener("click", function () {
    if (session) connect(session.roomId, session.name, true);
  });
  $("sound-btn").addEventListener("click", function () {
    soundEnabled = !soundEnabled;
    $("sound-btn").setAttribute("aria-pressed", String(soundEnabled));
    if (soundEnabled) {
      playSound("celebration.mp3");
    } else {
      stopSound();
      $("sound-status").textContent = "Sound effects are off. Turning them on plays a preview.";
    }
  });
  document.querySelectorAll(".vote-card").forEach(function (button) {
    button.addEventListener("click", function () {
      if (!session || session.revealed || session.pendingValue !== null) return;
      session.selectedValue = button.getAttribute("data-value");
      $("vote-status").textContent = "Estimate selected. Submit when you are ready.";
      renderVoting();
    });
  });
  $("submit-vote-btn").addEventListener("click", function () {
    var s = session;
    if (!s || s.selectedValue === null || s.revealed || s.pendingValue !== null) return;
    var value = s.selectedValue;
    if (!sendMessage("vote", value)) return;
    s.pendingValue = value;
    $("vote-status").textContent = "Estimate submitted; waiting for the room update.";
    renderVoting();
  });
  $("reveal-btn").addEventListener("click", function () {
    if (sendMessage("reveal")) $("vote-status").textContent = "Reveal requested; waiting for the room update.";
  });
  $("reset-btn").addEventListener("click", function () {
    if (sendMessage("reset")) $("vote-status").textContent = "New round requested; waiting for the room update.";
  });
  $("ticket-label").addEventListener("input", function () {
    ticketLabel = $("ticket-label").value;
  });
  $("copy-btn").addEventListener("click", function () {
    var link = $("room-link").textContent;
    var done = function () { $("copy-msg").textContent = "Link copied."; };
    var fail = function () {
      var r = document.createRange();
      r.selectNodeContents($("room-link"));
      var sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      $("copy-msg").textContent = "Couldn't copy automatically. The link is selected, so copy it manually.";
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(done, fail); else fail();
  });
  $("qr-btn").addEventListener("click", function () {
    if (!$("qr-panel").hidden) clearQr();
    else if (session) showQr(shareLink(session.roomId));
  });
  ["name", "code"].forEach(function (id) {
    $(id).addEventListener("input", function () { setFieldError(id, ""); });
  });

  // Landing with a room link: prefill the code and explain what happens.
  var linked = new URLSearchParams(location.search).get("room");
  if (linked !== null) {
    var parsed = parseRoom(linked);
    $("code").value = linked;
    var n = $("landing-notice");
    n.hidden = false;
    if (parsed) {
      n.textContent = wasInRoom(parsed)
        ? "You were previously in room " + parsed + ". Your previous vote was not retained. Enter your name and join again to start a new session."
        : "You've been invited to room " + parsed + ". Enter your display name and choose Join room.";
    } else {
      n.className = "notice bad";
      n.textContent = "The room code in this link isn't valid. Check the link or type the code below.";
    }
  }
  show("landing");
})();

/*
 * qrcode-generator 1.4.4, https://github.com/kazuhikoarase/qrcode-generator
 *
 * MIT License
 *
 * Copyright (c) 2009 Kazuhiko Arase
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

//---------------------------------------------------------------------
//
// QR Code Generator for JavaScript
//
// Copyright (c) 2009 Kazuhiko Arase
//
// URL: http://www.d-project.com/
//
// Licensed under the MIT license:
//  http://www.opensource.org/licenses/mit-license.php
//
// The word 'QR Code' is registered trademark of
// DENSO WAVE INCORPORATED
//  http://www.denso-wave.com/qrcode/faqpatent-e.html
//
//---------------------------------------------------------------------

var qrcode = function() {

  //---------------------------------------------------------------------
  // qrcode
  //---------------------------------------------------------------------

  /**
   * qrcode
   * @param typeNumber 1 to 40
   * @param errorCorrectionLevel 'L','M','Q','H'
   */
  var qrcode = function(typeNumber, errorCorrectionLevel) {

    var PAD0 = 0xEC;
    var PAD1 = 0x11;

    var _typeNumber = typeNumber;
    var _errorCorrectionLevel = QRErrorCorrectionLevel[errorCorrectionLevel];
    var _modules = null;
    var _moduleCount = 0;
    var _dataCache = null;
    var _dataList = [];

    var _this = {};

    var makeImpl = function(test, maskPattern) {

      _moduleCount = _typeNumber * 4 + 17;
      _modules = function(moduleCount) {
        var modules = new Array(moduleCount);
        for (var row = 0; row < moduleCount; row += 1) {
          modules[row] = new Array(moduleCount);
          for (var col = 0; col < moduleCount; col += 1) {
            modules[row][col] = null;
          }
        }
        return modules;
      }(_moduleCount);

      setupPositionProbePattern(0, 0);
      setupPositionProbePattern(_moduleCount - 7, 0);
      setupPositionProbePattern(0, _moduleCount - 7);
      setupPositionAdjustPattern();
      setupTimingPattern();
      setupTypeInfo(test, maskPattern);

      if (_typeNumber >= 7) {
        setupTypeNumber(test);
      }

      if (_dataCache == null) {
        _dataCache = createData(_typeNumber, _errorCorrectionLevel, _dataList);
      }

      mapData(_dataCache, maskPattern);
    };

    var setupPositionProbePattern = function(row, col) {

      for (var r = -1; r <= 7; r += 1) {

        if (row + r <= -1 || _moduleCount <= row + r) continue;

        for (var c = -1; c <= 7; c += 1) {

          if (col + c <= -1 || _moduleCount <= col + c) continue;

          if ( (0 <= r && r <= 6 && (c == 0 || c == 6) )
              || (0 <= c && c <= 6 && (r == 0 || r == 6) )
              || (2 <= r && r <= 4 && 2 <= c && c <= 4) ) {
            _modules[row + r][col + c] = true;
          } else {
            _modules[row + r][col + c] = false;
          }
        }
      }
    };

    var getBestMaskPattern = function() {

      var minLostPoint = 0;
      var pattern = 0;

      for (var i = 0; i < 8; i += 1) {

        makeImpl(true, i);

        var lostPoint = QRUtil.getLostPoint(_this);

        if (i == 0 || minLostPoint > lostPoint) {
          minLostPoint = lostPoint;
          pattern = i;
        }
      }

      return pattern;
    };

    var setupTimingPattern = function() {

      for (var r = 8; r < _moduleCount - 8; r += 1) {
        if (_modules[r][6] != null) {
          continue;
        }
        _modules[r][6] = (r % 2 == 0);
      }

      for (var c = 8; c < _moduleCount - 8; c += 1) {
        if (_modules[6][c] != null) {
          continue;
        }
        _modules[6][c] = (c % 2 == 0);
      }
    };

    var setupPositionAdjustPattern = function() {

      var pos = QRUtil.getPatternPosition(_typeNumber);

      for (var i = 0; i < pos.length; i += 1) {

        for (var j = 0; j < pos.length; j += 1) {

          var row = pos[i];
          var col = pos[j];

          if (_modules[row][col] != null) {
            continue;
          }

          for (var r = -2; r <= 2; r += 1) {

            for (var c = -2; c <= 2; c += 1) {

              if (r == -2 || r == 2 || c == -2 || c == 2
                  || (r == 0 && c == 0) ) {
                _modules[row + r][col + c] = true;
              } else {
                _modules[row + r][col + c] = false;
              }
            }
          }
        }
      }
    };

    var setupTypeNumber = function(test) {

      var bits = QRUtil.getBCHTypeNumber(_typeNumber);

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[Math.floor(i / 3)][i % 3 + _moduleCount - 8 - 3] = mod;
      }

      for (var i = 0; i < 18; i += 1) {
        var mod = (!test && ( (bits >> i) & 1) == 1);
        _modules[i % 3 + _moduleCount - 8 - 3][Math.floor(i / 3)] = mod;
      }
    };

    var setupTypeInfo = function(test, maskPattern) {

      var data = (_errorCorrectionLevel << 3) | maskPattern;
      var bits = QRUtil.getBCHTypeInfo(data);

      // vertical
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 6) {
          _modules[i][8] = mod;
        } else if (i < 8) {
          _modules[i + 1][8] = mod;
        } else {
          _modules[_moduleCount - 15 + i][8] = mod;
        }
      }

      // horizontal
      for (var i = 0; i < 15; i += 1) {

        var mod = (!test && ( (bits >> i) & 1) == 1);

        if (i < 8) {
          _modules[8][_moduleCount - i - 1] = mod;
        } else if (i < 9) {
          _modules[8][15 - i - 1 + 1] = mod;
        } else {
          _modules[8][15 - i - 1] = mod;
        }
      }

      // fixed module
      _modules[_moduleCount - 8][8] = (!test);
    };

    var mapData = function(data, maskPattern) {

      var inc = -1;
      var row = _moduleCount - 1;
      var bitIndex = 7;
      var byteIndex = 0;
      var maskFunc = QRUtil.getMaskFunction(maskPattern);

      for (var col = _moduleCount - 1; col > 0; col -= 2) {

        if (col == 6) col -= 1;

        while (true) {

          for (var c = 0; c < 2; c += 1) {

            if (_modules[row][col - c] == null) {

              var dark = false;

              if (byteIndex < data.length) {
                dark = ( ( (data[byteIndex] >>> bitIndex) & 1) == 1);
              }

              var mask = maskFunc(row, col - c);

              if (mask) {
                dark = !dark;
              }

              _modules[row][col - c] = dark;
              bitIndex -= 1;

              if (bitIndex == -1) {
                byteIndex += 1;
                bitIndex = 7;
              }
            }
          }

          row += inc;

          if (row < 0 || _moduleCount <= row) {
            row -= inc;
            inc = -inc;
            break;
          }
        }
      }
    };

    var createBytes = function(buffer, rsBlocks) {

      var offset = 0;

      var maxDcCount = 0;
      var maxEcCount = 0;

      var dcdata = new Array(rsBlocks.length);
      var ecdata = new Array(rsBlocks.length);

      for (var r = 0; r < rsBlocks.length; r += 1) {

        var dcCount = rsBlocks[r].dataCount;
        var ecCount = rsBlocks[r].totalCount - dcCount;

        maxDcCount = Math.max(maxDcCount, dcCount);
        maxEcCount = Math.max(maxEcCount, ecCount);

        dcdata[r] = new Array(dcCount);

        for (var i = 0; i < dcdata[r].length; i += 1) {
          dcdata[r][i] = 0xff & buffer.getBuffer()[i + offset];
        }
        offset += dcCount;

        var rsPoly = QRUtil.getErrorCorrectPolynomial(ecCount);
        var rawPoly = qrPolynomial(dcdata[r], rsPoly.getLength() - 1);

        var modPoly = rawPoly.mod(rsPoly);
        ecdata[r] = new Array(rsPoly.getLength() - 1);
        for (var i = 0; i < ecdata[r].length; i += 1) {
          var modIndex = i + modPoly.getLength() - ecdata[r].length;
          ecdata[r][i] = (modIndex >= 0)? modPoly.getAt(modIndex) : 0;
        }
      }

      var totalCodeCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalCodeCount += rsBlocks[i].totalCount;
      }

      var data = new Array(totalCodeCount);
      var index = 0;

      for (var i = 0; i < maxDcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < dcdata[r].length) {
            data[index] = dcdata[r][i];
            index += 1;
          }
        }
      }

      for (var i = 0; i < maxEcCount; i += 1) {
        for (var r = 0; r < rsBlocks.length; r += 1) {
          if (i < ecdata[r].length) {
            data[index] = ecdata[r][i];
            index += 1;
          }
        }
      }

      return data;
    };

    var createData = function(typeNumber, errorCorrectionLevel, dataList) {

      var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, errorCorrectionLevel);

      var buffer = qrBitBuffer();

      for (var i = 0; i < dataList.length; i += 1) {
        var data = dataList[i];
        buffer.put(data.getMode(), 4);
        buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
        data.write(buffer);
      }

      // calc num max data.
      var totalDataCount = 0;
      for (var i = 0; i < rsBlocks.length; i += 1) {
        totalDataCount += rsBlocks[i].dataCount;
      }

      if (buffer.getLengthInBits() > totalDataCount * 8) {
        throw 'code length overflow. ('
          + buffer.getLengthInBits()
          + '>'
          + totalDataCount * 8
          + ')';
      }

      // end code
      if (buffer.getLengthInBits() + 4 <= totalDataCount * 8) {
        buffer.put(0, 4);
      }

      // padding
      while (buffer.getLengthInBits() % 8 != 0) {
        buffer.putBit(false);
      }

      // padding
      while (true) {

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD0, 8);

        if (buffer.getLengthInBits() >= totalDataCount * 8) {
          break;
        }
        buffer.put(PAD1, 8);
      }

      return createBytes(buffer, rsBlocks);
    };

    _this.addData = function(data, mode) {

      mode = mode || 'Byte';

      var newData = null;

      switch(mode) {
      case 'Numeric' :
        newData = qrNumber(data);
        break;
      case 'Alphanumeric' :
        newData = qrAlphaNum(data);
        break;
      case 'Byte' :
        newData = qr8BitByte(data);
        break;
      case 'Kanji' :
        newData = qrKanji(data);
        break;
      default :
        throw 'mode:' + mode;
      }

      _dataList.push(newData);
      _dataCache = null;
    };

    _this.isDark = function(row, col) {
      if (row < 0 || _moduleCount <= row || col < 0 || _moduleCount <= col) {
        throw row + ',' + col;
      }
      return _modules[row][col];
    };

    _this.getModuleCount = function() {
      return _moduleCount;
    };

    _this.make = function() {
      if (_typeNumber < 1) {
        var typeNumber = 1;

        for (; typeNumber < 40; typeNumber++) {
          var rsBlocks = QRRSBlock.getRSBlocks(typeNumber, _errorCorrectionLevel);
          var buffer = qrBitBuffer();

          for (var i = 0; i < _dataList.length; i++) {
            var data = _dataList[i];
            buffer.put(data.getMode(), 4);
            buffer.put(data.getLength(), QRUtil.getLengthInBits(data.getMode(), typeNumber) );
            data.write(buffer);
          }

          var totalDataCount = 0;
          for (var i = 0; i < rsBlocks.length; i++) {
            totalDataCount += rsBlocks[i].dataCount;
          }

          if (buffer.getLengthInBits() <= totalDataCount * 8) {
            break;
          }
        }

        _typeNumber = typeNumber;
      }

      makeImpl(false, getBestMaskPattern() );
    };

    _this.createTableTag = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var qrHtml = '';

      qrHtml += '<table style="';
      qrHtml += ' border-width: 0px; border-style: none;';
      qrHtml += ' border-collapse: collapse;';
      qrHtml += ' padding: 0px; margin: ' + margin + 'px;';
      qrHtml += '">';
      qrHtml += '<tbody>';

      for (var r = 0; r < _this.getModuleCount(); r += 1) {

        qrHtml += '<tr>';

        for (var c = 0; c < _this.getModuleCount(); c += 1) {
          qrHtml += '<td style="';
          qrHtml += ' border-width: 0px; border-style: none;';
          qrHtml += ' border-collapse: collapse;';
          qrHtml += ' padding: 0px; margin: 0px;';
          qrHtml += ' width: ' + cellSize + 'px;';
          qrHtml += ' height: ' + cellSize + 'px;';
          qrHtml += ' background-color: ';
          qrHtml += _this.isDark(r, c)? '#000000' : '#ffffff';
          qrHtml += ';';
          qrHtml += '"/>';
        }

        qrHtml += '</tr>';
      }

      qrHtml += '</tbody>';
      qrHtml += '</table>';

      return qrHtml;
    };

    _this.createSvgTag = function(cellSize, margin, alt, title) {

      var opts = {};
      if (typeof arguments[0] == 'object') {
        // Called by options.
        opts = arguments[0];
        // overwrite cellSize and margin.
        cellSize = opts.cellSize;
        margin = opts.margin;
        alt = opts.alt;
        title = opts.title;
      }

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      // Compose alt property surrogate
      alt = (typeof alt === 'string') ? {text: alt} : alt || {};
      alt.text = alt.text || null;
      alt.id = (alt.text) ? alt.id || 'qrcode-description' : null;

      // Compose title property surrogate
      title = (typeof title === 'string') ? {text: title} : title || {};
      title.text = title.text || null;
      title.id = (title.text) ? title.id || 'qrcode-title' : null;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var c, mc, r, mr, qrSvg='', rect;

      rect = 'l' + cellSize + ',0 0,' + cellSize +
        ' -' + cellSize + ',0 0,-' + cellSize + 'z ';

      qrSvg += '<svg version="1.1" xmlns="http://www.w3.org/2000/svg"';
      qrSvg += !opts.scalable ? ' width="' + size + 'px" height="' + size + 'px"' : '';
      qrSvg += ' viewBox="0 0 ' + size + ' ' + size + '" ';
      qrSvg += ' preserveAspectRatio="xMinYMin meet"';
      qrSvg += (title.text || alt.text) ? ' role="img" aria-labelledby="' +
          escapeXml([title.id, alt.id].join(' ').trim() ) + '"' : '';
      qrSvg += '>';
      qrSvg += (title.text) ? '<title id="' + escapeXml(title.id) + '">' +
          escapeXml(title.text) + '</title>' : '';
      qrSvg += (alt.text) ? '<description id="' + escapeXml(alt.id) + '">' +
          escapeXml(alt.text) + '</description>' : '';
      qrSvg += '<rect width="100%" height="100%" fill="white" cx="0" cy="0"/>';
      qrSvg += '<path d="';

      for (r = 0; r < _this.getModuleCount(); r += 1) {
        mr = r * cellSize + margin;
        for (c = 0; c < _this.getModuleCount(); c += 1) {
          if (_this.isDark(r, c) ) {
            mc = c*cellSize+margin;
            qrSvg += 'M' + mc + ',' + mr + rect;
          }
        }
      }

      qrSvg += '" stroke="transparent" fill="black"/>';
      qrSvg += '</svg>';

      return qrSvg;
    };

    _this.createDataURL = function(cellSize, margin) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      return createDataURL(size, size, function(x, y) {
        if (min <= x && x < max && min <= y && y < max) {
          var c = Math.floor( (x - min) / cellSize);
          var r = Math.floor( (y - min) / cellSize);
          return _this.isDark(r, c)? 0 : 1;
        } else {
          return 1;
        }
      } );
    };

    _this.createImgTag = function(cellSize, margin, alt) {

      cellSize = cellSize || 2;
      margin = (typeof margin == 'undefined')? cellSize * 4 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;

      var img = '';
      img += '<img';
      img += '\u0020src="';
      img += _this.createDataURL(cellSize, margin);
      img += '"';
      img += '\u0020width="';
      img += size;
      img += '"';
      img += '\u0020height="';
      img += size;
      img += '"';
      if (alt) {
        img += '\u0020alt="';
        img += escapeXml(alt);
        img += '"';
      }
      img += '/>';

      return img;
    };

    var escapeXml = function(s) {
      var escaped = '';
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charAt(i);
        switch(c) {
        case '<': escaped += '&lt;'; break;
        case '>': escaped += '&gt;'; break;
        case '&': escaped += '&amp;'; break;
        case '"': escaped += '&quot;'; break;
        default : escaped += c; break;
        }
      }
      return escaped;
    };

    var _createHalfASCII = function(margin) {
      var cellSize = 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r1, r2, p;

      var blocks = {
        '██': '█',
        '█ ': '▀',
        ' █': '▄',
        '  ': ' '
      };

      var blocksLastLineNoMargin = {
        '██': '▀',
        '█ ': '▀',
        ' █': ' ',
        '  ': ' '
      };

      var ascii = '';
      for (y = 0; y < size; y += 2) {
        r1 = Math.floor((y - min) / cellSize);
        r2 = Math.floor((y + 1 - min) / cellSize);
        for (x = 0; x < size; x += 1) {
          p = '█';

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r1, Math.floor((x - min) / cellSize))) {
            p = ' ';
          }

          if (min <= x && x < max && min <= y+1 && y+1 < max && _this.isDark(r2, Math.floor((x - min) / cellSize))) {
            p += ' ';
          }
          else {
            p += '█';
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          ascii += (margin < 1 && y+1 >= max) ? blocksLastLineNoMargin[p] : blocks[p];
        }

        ascii += '\n';
      }

      if (size % 2 && margin > 0) {
        return ascii.substring(0, ascii.length - size - 1) + Array(size+1).join('▀');
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.createASCII = function(cellSize, margin) {
      cellSize = cellSize || 1;

      if (cellSize < 2) {
        return _createHalfASCII(margin);
      }

      cellSize -= 1;
      margin = (typeof margin == 'undefined')? cellSize * 2 : margin;

      var size = _this.getModuleCount() * cellSize + margin * 2;
      var min = margin;
      var max = size - margin;

      var y, x, r, p;

      var white = Array(cellSize+1).join('██');
      var black = Array(cellSize+1).join('  ');

      var ascii = '';
      var line = '';
      for (y = 0; y < size; y += 1) {
        r = Math.floor( (y - min) / cellSize);
        line = '';
        for (x = 0; x < size; x += 1) {
          p = 1;

          if (min <= x && x < max && min <= y && y < max && _this.isDark(r, Math.floor((x - min) / cellSize))) {
            p = 0;
          }

          // Output 2 characters per pixel, to create full square. 1 character per pixels gives only half width of square.
          line += p ? white : black;
        }

        for (r = 0; r < cellSize; r += 1) {
          ascii += line + '\n';
        }
      }

      return ascii.substring(0, ascii.length-1);
    };

    _this.renderTo2dContext = function(context, cellSize) {
      cellSize = cellSize || 2;
      var length = _this.getModuleCount();
      for (var row = 0; row < length; row++) {
        for (var col = 0; col < length; col++) {
          context.fillStyle = _this.isDark(row, col) ? 'black' : 'white';
          context.fillRect(row * cellSize, col * cellSize, cellSize, cellSize);
        }
      }
    }

    return _this;
  };

  //---------------------------------------------------------------------
  // qrcode.stringToBytes
  //---------------------------------------------------------------------

  qrcode.stringToBytesFuncs = {
    'default' : function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        bytes.push(c & 0xff);
      }
      return bytes;
    }
  };

  qrcode.stringToBytes = qrcode.stringToBytesFuncs['default'];

  //---------------------------------------------------------------------
  // qrcode.createStringToBytes
  //---------------------------------------------------------------------

  /**
   * @param unicodeData base64 string of byte array.
   * [16bit Unicode],[16bit Bytes], ...
   * @param numChars
   */
  qrcode.createStringToBytes = function(unicodeData, numChars) {

    // create conversion map.

    var unicodeMap = function() {

      var bin = base64DecodeInputStream(unicodeData);
      var read = function() {
        var b = bin.read();
        if (b == -1) throw 'eof';
        return b;
      };

      var count = 0;
      var unicodeMap = {};
      while (true) {
        var b0 = bin.read();
        if (b0 == -1) break;
        var b1 = read();
        var b2 = read();
        var b3 = read();
        var k = String.fromCharCode( (b0 << 8) | b1);
        var v = (b2 << 8) | b3;
        unicodeMap[k] = v;
        count += 1;
      }
      if (count != numChars) {
        throw count + ' != ' + numChars;
      }

      return unicodeMap;
    }();

    var unknownChar = '?'.charCodeAt(0);

    return function(s) {
      var bytes = [];
      for (var i = 0; i < s.length; i += 1) {
        var c = s.charCodeAt(i);
        if (c < 128) {
          bytes.push(c);
        } else {
          var b = unicodeMap[s.charAt(i)];
          if (typeof b == 'number') {
            if ( (b & 0xff) == b) {
              // 1byte
              bytes.push(b);
            } else {
              // 2bytes
              bytes.push(b >>> 8);
              bytes.push(b & 0xff);
            }
          } else {
            bytes.push(unknownChar);
          }
        }
      }
      return bytes;
    };
  };

  //---------------------------------------------------------------------
  // QRMode
  //---------------------------------------------------------------------

  var QRMode = {
    MODE_NUMBER :    1 << 0,
    MODE_ALPHA_NUM : 1 << 1,
    MODE_8BIT_BYTE : 1 << 2,
    MODE_KANJI :     1 << 3
  };

  //---------------------------------------------------------------------
  // QRErrorCorrectionLevel
  //---------------------------------------------------------------------

  var QRErrorCorrectionLevel = {
    L : 1,
    M : 0,
    Q : 3,
    H : 2
  };

  //---------------------------------------------------------------------
  // QRMaskPattern
  //---------------------------------------------------------------------

  var QRMaskPattern = {
    PATTERN000 : 0,
    PATTERN001 : 1,
    PATTERN010 : 2,
    PATTERN011 : 3,
    PATTERN100 : 4,
    PATTERN101 : 5,
    PATTERN110 : 6,
    PATTERN111 : 7
  };

  //---------------------------------------------------------------------
  // QRUtil
  //---------------------------------------------------------------------

  var QRUtil = function() {

    var PATTERN_POSITION_TABLE = [
      [],
      [6, 18],
      [6, 22],
      [6, 26],
      [6, 30],
      [6, 34],
      [6, 22, 38],
      [6, 24, 42],
      [6, 26, 46],
      [6, 28, 50],
      [6, 30, 54],
      [6, 32, 58],
      [6, 34, 62],
      [6, 26, 46, 66],
      [6, 26, 48, 70],
      [6, 26, 50, 74],
      [6, 30, 54, 78],
      [6, 30, 56, 82],
      [6, 30, 58, 86],
      [6, 34, 62, 90],
      [6, 28, 50, 72, 94],
      [6, 26, 50, 74, 98],
      [6, 30, 54, 78, 102],
      [6, 28, 54, 80, 106],
      [6, 32, 58, 84, 110],
      [6, 30, 58, 86, 114],
      [6, 34, 62, 90, 118],
      [6, 26, 50, 74, 98, 122],
      [6, 30, 54, 78, 102, 126],
      [6, 26, 52, 78, 104, 130],
      [6, 30, 56, 82, 108, 134],
      [6, 34, 60, 86, 112, 138],
      [6, 30, 58, 86, 114, 142],
      [6, 34, 62, 90, 118, 146],
      [6, 30, 54, 78, 102, 126, 150],
      [6, 24, 50, 76, 102, 128, 154],
      [6, 28, 54, 80, 106, 132, 158],
      [6, 32, 58, 84, 110, 136, 162],
      [6, 26, 54, 82, 110, 138, 166],
      [6, 30, 58, 86, 114, 142, 170]
    ];
    var G15 = (1 << 10) | (1 << 8) | (1 << 5) | (1 << 4) | (1 << 2) | (1 << 1) | (1 << 0);
    var G18 = (1 << 12) | (1 << 11) | (1 << 10) | (1 << 9) | (1 << 8) | (1 << 5) | (1 << 2) | (1 << 0);
    var G15_MASK = (1 << 14) | (1 << 12) | (1 << 10) | (1 << 4) | (1 << 1);

    var _this = {};

    var getBCHDigit = function(data) {
      var digit = 0;
      while (data != 0) {
        digit += 1;
        data >>>= 1;
      }
      return digit;
    };

    _this.getBCHTypeInfo = function(data) {
      var d = data << 10;
      while (getBCHDigit(d) - getBCHDigit(G15) >= 0) {
        d ^= (G15 << (getBCHDigit(d) - getBCHDigit(G15) ) );
      }
      return ( (data << 10) | d) ^ G15_MASK;
    };

    _this.getBCHTypeNumber = function(data) {
      var d = data << 12;
      while (getBCHDigit(d) - getBCHDigit(G18) >= 0) {
        d ^= (G18 << (getBCHDigit(d) - getBCHDigit(G18) ) );
      }
      return (data << 12) | d;
    };

    _this.getPatternPosition = function(typeNumber) {
      return PATTERN_POSITION_TABLE[typeNumber - 1];
    };

    _this.getMaskFunction = function(maskPattern) {

      switch (maskPattern) {

      case QRMaskPattern.PATTERN000 :
        return function(i, j) { return (i + j) % 2 == 0; };
      case QRMaskPattern.PATTERN001 :
        return function(i, j) { return i % 2 == 0; };
      case QRMaskPattern.PATTERN010 :
        return function(i, j) { return j % 3 == 0; };
      case QRMaskPattern.PATTERN011 :
        return function(i, j) { return (i + j) % 3 == 0; };
      case QRMaskPattern.PATTERN100 :
        return function(i, j) { return (Math.floor(i / 2) + Math.floor(j / 3) ) % 2 == 0; };
      case QRMaskPattern.PATTERN101 :
        return function(i, j) { return (i * j) % 2 + (i * j) % 3 == 0; };
      case QRMaskPattern.PATTERN110 :
        return function(i, j) { return ( (i * j) % 2 + (i * j) % 3) % 2 == 0; };
      case QRMaskPattern.PATTERN111 :
        return function(i, j) { return ( (i * j) % 3 + (i + j) % 2) % 2 == 0; };

      default :
        throw 'bad maskPattern:' + maskPattern;
      }
    };

    _this.getErrorCorrectPolynomial = function(errorCorrectLength) {
      var a = qrPolynomial([1], 0);
      for (var i = 0; i < errorCorrectLength; i += 1) {
        a = a.multiply(qrPolynomial([1, QRMath.gexp(i)], 0) );
      }
      return a;
    };

    _this.getLengthInBits = function(mode, type) {

      if (1 <= type && type < 10) {

        // 1 - 9

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 10;
        case QRMode.MODE_ALPHA_NUM : return 9;
        case QRMode.MODE_8BIT_BYTE : return 8;
        case QRMode.MODE_KANJI     : return 8;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 27) {

        // 10 - 26

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 12;
        case QRMode.MODE_ALPHA_NUM : return 11;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 10;
        default :
          throw 'mode:' + mode;
        }

      } else if (type < 41) {

        // 27 - 40

        switch(mode) {
        case QRMode.MODE_NUMBER    : return 14;
        case QRMode.MODE_ALPHA_NUM : return 13;
        case QRMode.MODE_8BIT_BYTE : return 16;
        case QRMode.MODE_KANJI     : return 12;
        default :
          throw 'mode:' + mode;
        }

      } else {
        throw 'type:' + type;
      }
    };

    _this.getLostPoint = function(qrcode) {

      var moduleCount = qrcode.getModuleCount();

      var lostPoint = 0;

      // LEVEL1

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount; col += 1) {

          var sameCount = 0;
          var dark = qrcode.isDark(row, col);

          for (var r = -1; r <= 1; r += 1) {

            if (row + r < 0 || moduleCount <= row + r) {
              continue;
            }

            for (var c = -1; c <= 1; c += 1) {

              if (col + c < 0 || moduleCount <= col + c) {
                continue;
              }

              if (r == 0 && c == 0) {
                continue;
              }

              if (dark == qrcode.isDark(row + r, col + c) ) {
                sameCount += 1;
              }
            }
          }

          if (sameCount > 5) {
            lostPoint += (3 + sameCount - 5);
          }
        }
      };

      // LEVEL2

      for (var row = 0; row < moduleCount - 1; row += 1) {
        for (var col = 0; col < moduleCount - 1; col += 1) {
          var count = 0;
          if (qrcode.isDark(row, col) ) count += 1;
          if (qrcode.isDark(row + 1, col) ) count += 1;
          if (qrcode.isDark(row, col + 1) ) count += 1;
          if (qrcode.isDark(row + 1, col + 1) ) count += 1;
          if (count == 0 || count == 4) {
            lostPoint += 3;
          }
        }
      }

      // LEVEL3

      for (var row = 0; row < moduleCount; row += 1) {
        for (var col = 0; col < moduleCount - 6; col += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row, col + 1)
              &&  qrcode.isDark(row, col + 2)
              &&  qrcode.isDark(row, col + 3)
              &&  qrcode.isDark(row, col + 4)
              && !qrcode.isDark(row, col + 5)
              &&  qrcode.isDark(row, col + 6) ) {
            lostPoint += 40;
          }
        }
      }

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount - 6; row += 1) {
          if (qrcode.isDark(row, col)
              && !qrcode.isDark(row + 1, col)
              &&  qrcode.isDark(row + 2, col)
              &&  qrcode.isDark(row + 3, col)
              &&  qrcode.isDark(row + 4, col)
              && !qrcode.isDark(row + 5, col)
              &&  qrcode.isDark(row + 6, col) ) {
            lostPoint += 40;
          }
        }
      }

      // LEVEL4

      var darkCount = 0;

      for (var col = 0; col < moduleCount; col += 1) {
        for (var row = 0; row < moduleCount; row += 1) {
          if (qrcode.isDark(row, col) ) {
            darkCount += 1;
          }
        }
      }

      var ratio = Math.abs(100 * darkCount / moduleCount / moduleCount - 50) / 5;
      lostPoint += ratio * 10;

      return lostPoint;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // QRMath
  //---------------------------------------------------------------------

  var QRMath = function() {

    var EXP_TABLE = new Array(256);
    var LOG_TABLE = new Array(256);

    // initialize tables
    for (var i = 0; i < 8; i += 1) {
      EXP_TABLE[i] = 1 << i;
    }
    for (var i = 8; i < 256; i += 1) {
      EXP_TABLE[i] = EXP_TABLE[i - 4]
        ^ EXP_TABLE[i - 5]
        ^ EXP_TABLE[i - 6]
        ^ EXP_TABLE[i - 8];
    }
    for (var i = 0; i < 255; i += 1) {
      LOG_TABLE[EXP_TABLE[i] ] = i;
    }

    var _this = {};

    _this.glog = function(n) {

      if (n < 1) {
        throw 'glog(' + n + ')';
      }

      return LOG_TABLE[n];
    };

    _this.gexp = function(n) {

      while (n < 0) {
        n += 255;
      }

      while (n >= 256) {
        n -= 255;
      }

      return EXP_TABLE[n];
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrPolynomial
  //---------------------------------------------------------------------

  function qrPolynomial(num, shift) {

    if (typeof num.length == 'undefined') {
      throw num.length + '/' + shift;
    }

    var _num = function() {
      var offset = 0;
      while (offset < num.length && num[offset] == 0) {
        offset += 1;
      }
      var _num = new Array(num.length - offset + shift);
      for (var i = 0; i < num.length - offset; i += 1) {
        _num[i] = num[i + offset];
      }
      return _num;
    }();

    var _this = {};

    _this.getAt = function(index) {
      return _num[index];
    };

    _this.getLength = function() {
      return _num.length;
    };

    _this.multiply = function(e) {

      var num = new Array(_this.getLength() + e.getLength() - 1);

      for (var i = 0; i < _this.getLength(); i += 1) {
        for (var j = 0; j < e.getLength(); j += 1) {
          num[i + j] ^= QRMath.gexp(QRMath.glog(_this.getAt(i) ) + QRMath.glog(e.getAt(j) ) );
        }
      }

      return qrPolynomial(num, 0);
    };

    _this.mod = function(e) {

      if (_this.getLength() - e.getLength() < 0) {
        return _this;
      }

      var ratio = QRMath.glog(_this.getAt(0) ) - QRMath.glog(e.getAt(0) );

      var num = new Array(_this.getLength() );
      for (var i = 0; i < _this.getLength(); i += 1) {
        num[i] = _this.getAt(i);
      }

      for (var i = 0; i < e.getLength(); i += 1) {
        num[i] ^= QRMath.gexp(QRMath.glog(e.getAt(i) ) + ratio);
      }

      // recursive call
      return qrPolynomial(num, 0).mod(e);
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // QRRSBlock
  //---------------------------------------------------------------------

  var QRRSBlock = function() {

    var RS_BLOCK_TABLE = [

      // L
      // M
      // Q
      // H

      // 1
      [1, 26, 19],
      [1, 26, 16],
      [1, 26, 13],
      [1, 26, 9],

      // 2
      [1, 44, 34],
      [1, 44, 28],
      [1, 44, 22],
      [1, 44, 16],

      // 3
      [1, 70, 55],
      [1, 70, 44],
      [2, 35, 17],
      [2, 35, 13],

      // 4
      [1, 100, 80],
      [2, 50, 32],
      [2, 50, 24],
      [4, 25, 9],

      // 5
      [1, 134, 108],
      [2, 67, 43],
      [2, 33, 15, 2, 34, 16],
      [2, 33, 11, 2, 34, 12],

      // 6
      [2, 86, 68],
      [4, 43, 27],
      [4, 43, 19],
      [4, 43, 15],

      // 7
      [2, 98, 78],
      [4, 49, 31],
      [2, 32, 14, 4, 33, 15],
      [4, 39, 13, 1, 40, 14],

      // 8
      [2, 121, 97],
      [2, 60, 38, 2, 61, 39],
      [4, 40, 18, 2, 41, 19],
      [4, 40, 14, 2, 41, 15],

      // 9
      [2, 146, 116],
      [3, 58, 36, 2, 59, 37],
      [4, 36, 16, 4, 37, 17],
      [4, 36, 12, 4, 37, 13],

      // 10
      [2, 86, 68, 2, 87, 69],
      [4, 69, 43, 1, 70, 44],
      [6, 43, 19, 2, 44, 20],
      [6, 43, 15, 2, 44, 16],

      // 11
      [4, 101, 81],
      [1, 80, 50, 4, 81, 51],
      [4, 50, 22, 4, 51, 23],
      [3, 36, 12, 8, 37, 13],

      // 12
      [2, 116, 92, 2, 117, 93],
      [6, 58, 36, 2, 59, 37],
      [4, 46, 20, 6, 47, 21],
      [7, 42, 14, 4, 43, 15],

      // 13
      [4, 133, 107],
      [8, 59, 37, 1, 60, 38],
      [8, 44, 20, 4, 45, 21],
      [12, 33, 11, 4, 34, 12],

      // 14
      [3, 145, 115, 1, 146, 116],
      [4, 64, 40, 5, 65, 41],
      [11, 36, 16, 5, 37, 17],
      [11, 36, 12, 5, 37, 13],

      // 15
      [5, 109, 87, 1, 110, 88],
      [5, 65, 41, 5, 66, 42],
      [5, 54, 24, 7, 55, 25],
      [11, 36, 12, 7, 37, 13],

      // 16
      [5, 122, 98, 1, 123, 99],
      [7, 73, 45, 3, 74, 46],
      [15, 43, 19, 2, 44, 20],
      [3, 45, 15, 13, 46, 16],

      // 17
      [1, 135, 107, 5, 136, 108],
      [10, 74, 46, 1, 75, 47],
      [1, 50, 22, 15, 51, 23],
      [2, 42, 14, 17, 43, 15],

      // 18
      [5, 150, 120, 1, 151, 121],
      [9, 69, 43, 4, 70, 44],
      [17, 50, 22, 1, 51, 23],
      [2, 42, 14, 19, 43, 15],

      // 19
      [3, 141, 113, 4, 142, 114],
      [3, 70, 44, 11, 71, 45],
      [17, 47, 21, 4, 48, 22],
      [9, 39, 13, 16, 40, 14],

      // 20
      [3, 135, 107, 5, 136, 108],
      [3, 67, 41, 13, 68, 42],
      [15, 54, 24, 5, 55, 25],
      [15, 43, 15, 10, 44, 16],

      // 21
      [4, 144, 116, 4, 145, 117],
      [17, 68, 42],
      [17, 50, 22, 6, 51, 23],
      [19, 46, 16, 6, 47, 17],

      // 22
      [2, 139, 111, 7, 140, 112],
      [17, 74, 46],
      [7, 54, 24, 16, 55, 25],
      [34, 37, 13],

      // 23
      [4, 151, 121, 5, 152, 122],
      [4, 75, 47, 14, 76, 48],
      [11, 54, 24, 14, 55, 25],
      [16, 45, 15, 14, 46, 16],

      // 24
      [6, 147, 117, 4, 148, 118],
      [6, 73, 45, 14, 74, 46],
      [11, 54, 24, 16, 55, 25],
      [30, 46, 16, 2, 47, 17],

      // 25
      [8, 132, 106, 4, 133, 107],
      [8, 75, 47, 13, 76, 48],
      [7, 54, 24, 22, 55, 25],
      [22, 45, 15, 13, 46, 16],

      // 26
      [10, 142, 114, 2, 143, 115],
      [19, 74, 46, 4, 75, 47],
      [28, 50, 22, 6, 51, 23],
      [33, 46, 16, 4, 47, 17],

      // 27
      [8, 152, 122, 4, 153, 123],
      [22, 73, 45, 3, 74, 46],
      [8, 53, 23, 26, 54, 24],
      [12, 45, 15, 28, 46, 16],

      // 28
      [3, 147, 117, 10, 148, 118],
      [3, 73, 45, 23, 74, 46],
      [4, 54, 24, 31, 55, 25],
      [11, 45, 15, 31, 46, 16],

      // 29
      [7, 146, 116, 7, 147, 117],
      [21, 73, 45, 7, 74, 46],
      [1, 53, 23, 37, 54, 24],
      [19, 45, 15, 26, 46, 16],

      // 30
      [5, 145, 115, 10, 146, 116],
      [19, 75, 47, 10, 76, 48],
      [15, 54, 24, 25, 55, 25],
      [23, 45, 15, 25, 46, 16],

      // 31
      [13, 145, 115, 3, 146, 116],
      [2, 74, 46, 29, 75, 47],
      [42, 54, 24, 1, 55, 25],
      [23, 45, 15, 28, 46, 16],

      // 32
      [17, 145, 115],
      [10, 74, 46, 23, 75, 47],
      [10, 54, 24, 35, 55, 25],
      [19, 45, 15, 35, 46, 16],

      // 33
      [17, 145, 115, 1, 146, 116],
      [14, 74, 46, 21, 75, 47],
      [29, 54, 24, 19, 55, 25],
      [11, 45, 15, 46, 46, 16],

      // 34
      [13, 145, 115, 6, 146, 116],
      [14, 74, 46, 23, 75, 47],
      [44, 54, 24, 7, 55, 25],
      [59, 46, 16, 1, 47, 17],

      // 35
      [12, 151, 121, 7, 152, 122],
      [12, 75, 47, 26, 76, 48],
      [39, 54, 24, 14, 55, 25],
      [22, 45, 15, 41, 46, 16],

      // 36
      [6, 151, 121, 14, 152, 122],
      [6, 75, 47, 34, 76, 48],
      [46, 54, 24, 10, 55, 25],
      [2, 45, 15, 64, 46, 16],

      // 37
      [17, 152, 122, 4, 153, 123],
      [29, 74, 46, 14, 75, 47],
      [49, 54, 24, 10, 55, 25],
      [24, 45, 15, 46, 46, 16],

      // 38
      [4, 152, 122, 18, 153, 123],
      [13, 74, 46, 32, 75, 47],
      [48, 54, 24, 14, 55, 25],
      [42, 45, 15, 32, 46, 16],

      // 39
      [20, 147, 117, 4, 148, 118],
      [40, 75, 47, 7, 76, 48],
      [43, 54, 24, 22, 55, 25],
      [10, 45, 15, 67, 46, 16],

      // 40
      [19, 148, 118, 6, 149, 119],
      [18, 75, 47, 31, 76, 48],
      [34, 54, 24, 34, 55, 25],
      [20, 45, 15, 61, 46, 16]
    ];

    var qrRSBlock = function(totalCount, dataCount) {
      var _this = {};
      _this.totalCount = totalCount;
      _this.dataCount = dataCount;
      return _this;
    };

    var _this = {};

    var getRsBlockTable = function(typeNumber, errorCorrectionLevel) {

      switch(errorCorrectionLevel) {
      case QRErrorCorrectionLevel.L :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 0];
      case QRErrorCorrectionLevel.M :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 1];
      case QRErrorCorrectionLevel.Q :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 2];
      case QRErrorCorrectionLevel.H :
        return RS_BLOCK_TABLE[(typeNumber - 1) * 4 + 3];
      default :
        return undefined;
      }
    };

    _this.getRSBlocks = function(typeNumber, errorCorrectionLevel) {

      var rsBlock = getRsBlockTable(typeNumber, errorCorrectionLevel);

      if (typeof rsBlock == 'undefined') {
        throw 'bad rs block @ typeNumber:' + typeNumber +
            '/errorCorrectionLevel:' + errorCorrectionLevel;
      }

      var length = rsBlock.length / 3;

      var list = [];

      for (var i = 0; i < length; i += 1) {

        var count = rsBlock[i * 3 + 0];
        var totalCount = rsBlock[i * 3 + 1];
        var dataCount = rsBlock[i * 3 + 2];

        for (var j = 0; j < count; j += 1) {
          list.push(qrRSBlock(totalCount, dataCount) );
        }
      }

      return list;
    };

    return _this;
  }();

  //---------------------------------------------------------------------
  // qrBitBuffer
  //---------------------------------------------------------------------

  var qrBitBuffer = function() {

    var _buffer = [];
    var _length = 0;

    var _this = {};

    _this.getBuffer = function() {
      return _buffer;
    };

    _this.getAt = function(index) {
      var bufIndex = Math.floor(index / 8);
      return ( (_buffer[bufIndex] >>> (7 - index % 8) ) & 1) == 1;
    };

    _this.put = function(num, length) {
      for (var i = 0; i < length; i += 1) {
        _this.putBit( ( (num >>> (length - i - 1) ) & 1) == 1);
      }
    };

    _this.getLengthInBits = function() {
      return _length;
    };

    _this.putBit = function(bit) {

      var bufIndex = Math.floor(_length / 8);
      if (_buffer.length <= bufIndex) {
        _buffer.push(0);
      }

      if (bit) {
        _buffer[bufIndex] |= (0x80 >>> (_length % 8) );
      }

      _length += 1;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrNumber
  //---------------------------------------------------------------------

  var qrNumber = function(data) {

    var _mode = QRMode.MODE_NUMBER;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var data = _data;

      var i = 0;

      while (i + 2 < data.length) {
        buffer.put(strToNum(data.substring(i, i + 3) ), 10);
        i += 3;
      }

      if (i < data.length) {
        if (data.length - i == 1) {
          buffer.put(strToNum(data.substring(i, i + 1) ), 4);
        } else if (data.length - i == 2) {
          buffer.put(strToNum(data.substring(i, i + 2) ), 7);
        }
      }
    };

    var strToNum = function(s) {
      var num = 0;
      for (var i = 0; i < s.length; i += 1) {
        num = num * 10 + chatToNum(s.charAt(i) );
      }
      return num;
    };

    var chatToNum = function(c) {
      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      }
      throw 'illegal char :' + c;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrAlphaNum
  //---------------------------------------------------------------------

  var qrAlphaNum = function(data) {

    var _mode = QRMode.MODE_ALPHA_NUM;
    var _data = data;

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _data.length;
    };

    _this.write = function(buffer) {

      var s = _data;

      var i = 0;

      while (i + 1 < s.length) {
        buffer.put(
          getCode(s.charAt(i) ) * 45 +
          getCode(s.charAt(i + 1) ), 11);
        i += 2;
      }

      if (i < s.length) {
        buffer.put(getCode(s.charAt(i) ), 6);
      }
    };

    var getCode = function(c) {

      if ('0' <= c && c <= '9') {
        return c.charCodeAt(0) - '0'.charCodeAt(0);
      } else if ('A' <= c && c <= 'Z') {
        return c.charCodeAt(0) - 'A'.charCodeAt(0) + 10;
      } else {
        switch (c) {
        case ' ' : return 36;
        case '$' : return 37;
        case '%' : return 38;
        case '*' : return 39;
        case '+' : return 40;
        case '-' : return 41;
        case '.' : return 42;
        case '/' : return 43;
        case ':' : return 44;
        default :
          throw 'illegal char :' + c;
        }
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qr8BitByte
  //---------------------------------------------------------------------

  var qr8BitByte = function(data) {

    var _mode = QRMode.MODE_8BIT_BYTE;
    var _data = data;
    var _bytes = qrcode.stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return _bytes.length;
    };

    _this.write = function(buffer) {
      for (var i = 0; i < _bytes.length; i += 1) {
        buffer.put(_bytes[i], 8);
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // qrKanji
  //---------------------------------------------------------------------

  var qrKanji = function(data) {

    var _mode = QRMode.MODE_KANJI;
    var _data = data;

    var stringToBytes = qrcode.stringToBytesFuncs['SJIS'];
    if (!stringToBytes) {
      throw 'sjis not supported.';
    }
    !function(c, code) {
      // self test for sjis support.
      var test = stringToBytes(c);
      if (test.length != 2 || ( (test[0] << 8) | test[1]) != code) {
        throw 'sjis not supported.';
      }
    }('\u53cb', 0x9746);

    var _bytes = stringToBytes(data);

    var _this = {};

    _this.getMode = function() {
      return _mode;
    };

    _this.getLength = function(buffer) {
      return ~~(_bytes.length / 2);
    };

    _this.write = function(buffer) {

      var data = _bytes;

      var i = 0;

      while (i + 1 < data.length) {

        var c = ( (0xff & data[i]) << 8) | (0xff & data[i + 1]);

        if (0x8140 <= c && c <= 0x9FFC) {
          c -= 0x8140;
        } else if (0xE040 <= c && c <= 0xEBBF) {
          c -= 0xC140;
        } else {
          throw 'illegal char at ' + (i + 1) + '/' + c;
        }

        c = ( (c >>> 8) & 0xff) * 0xC0 + (c & 0xff);

        buffer.put(c, 13);

        i += 2;
      }

      if (i < data.length) {
        throw 'illegal char at ' + (i + 1);
      }
    };

    return _this;
  };

  //=====================================================================
  // GIF Support etc.
  //

  //---------------------------------------------------------------------
  // byteArrayOutputStream
  //---------------------------------------------------------------------

  var byteArrayOutputStream = function() {

    var _bytes = [];

    var _this = {};

    _this.writeByte = function(b) {
      _bytes.push(b & 0xff);
    };

    _this.writeShort = function(i) {
      _this.writeByte(i);
      _this.writeByte(i >>> 8);
    };

    _this.writeBytes = function(b, off, len) {
      off = off || 0;
      len = len || b.length;
      for (var i = 0; i < len; i += 1) {
        _this.writeByte(b[i + off]);
      }
    };

    _this.writeString = function(s) {
      for (var i = 0; i < s.length; i += 1) {
        _this.writeByte(s.charCodeAt(i) );
      }
    };

    _this.toByteArray = function() {
      return _bytes;
    };

    _this.toString = function() {
      var s = '';
      s += '[';
      for (var i = 0; i < _bytes.length; i += 1) {
        if (i > 0) {
          s += ',';
        }
        s += _bytes[i];
      }
      s += ']';
      return s;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64EncodeOutputStream
  //---------------------------------------------------------------------

  var base64EncodeOutputStream = function() {

    var _buffer = 0;
    var _buflen = 0;
    var _length = 0;
    var _base64 = '';

    var _this = {};

    var writeEncoded = function(b) {
      _base64 += String.fromCharCode(encode(b & 0x3f) );
    };

    var encode = function(n) {
      if (n < 0) {
        // error.
      } else if (n < 26) {
        return 0x41 + n;
      } else if (n < 52) {
        return 0x61 + (n - 26);
      } else if (n < 62) {
        return 0x30 + (n - 52);
      } else if (n == 62) {
        return 0x2b;
      } else if (n == 63) {
        return 0x2f;
      }
      throw 'n:' + n;
    };

    _this.writeByte = function(n) {

      _buffer = (_buffer << 8) | (n & 0xff);
      _buflen += 8;
      _length += 1;

      while (_buflen >= 6) {
        writeEncoded(_buffer >>> (_buflen - 6) );
        _buflen -= 6;
      }
    };

    _this.flush = function() {

      if (_buflen > 0) {
        writeEncoded(_buffer << (6 - _buflen) );
        _buffer = 0;
        _buflen = 0;
      }

      if (_length % 3 != 0) {
        // padding
        var padlen = 3 - _length % 3;
        for (var i = 0; i < padlen; i += 1) {
          _base64 += '=';
        }
      }
    };

    _this.toString = function() {
      return _base64;
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // base64DecodeInputStream
  //---------------------------------------------------------------------

  var base64DecodeInputStream = function(str) {

    var _str = str;
    var _pos = 0;
    var _buffer = 0;
    var _buflen = 0;

    var _this = {};

    _this.read = function() {

      while (_buflen < 8) {

        if (_pos >= _str.length) {
          if (_buflen == 0) {
            return -1;
          }
          throw 'unexpected end of file./' + _buflen;
        }

        var c = _str.charAt(_pos);
        _pos += 1;

        if (c == '=') {
          _buflen = 0;
          return -1;
        } else if (c.match(/^\s$/) ) {
          // ignore if whitespace.
          continue;
        }

        _buffer = (_buffer << 6) | decode(c.charCodeAt(0) );
        _buflen += 6;
      }

      var n = (_buffer >>> (_buflen - 8) ) & 0xff;
      _buflen -= 8;
      return n;
    };

    var decode = function(c) {
      if (0x41 <= c && c <= 0x5a) {
        return c - 0x41;
      } else if (0x61 <= c && c <= 0x7a) {
        return c - 0x61 + 26;
      } else if (0x30 <= c && c <= 0x39) {
        return c - 0x30 + 52;
      } else if (c == 0x2b) {
        return 62;
      } else if (c == 0x2f) {
        return 63;
      } else {
        throw 'c:' + c;
      }
    };

    return _this;
  };

  //---------------------------------------------------------------------
  // gifImage (B/W)
  //---------------------------------------------------------------------

  var gifImage = function(width, height) {

    var _width = width;
    var _height = height;
    var _data = new Array(width * height);

    var _this = {};

    _this.setPixel = function(x, y, pixel) {
      _data[y * _width + x] = pixel;
    };

    _this.write = function(out) {

      //---------------------------------
      // GIF Signature

      out.writeString('GIF87a');

      //---------------------------------
      // Screen Descriptor

      out.writeShort(_width);
      out.writeShort(_height);

      out.writeByte(0x80); // 2bit
      out.writeByte(0);
      out.writeByte(0);

      //---------------------------------
      // Global Color Map

      // black
      out.writeByte(0x00);
      out.writeByte(0x00);
      out.writeByte(0x00);

      // white
      out.writeByte(0xff);
      out.writeByte(0xff);
      out.writeByte(0xff);

      //---------------------------------
      // Image Descriptor

      out.writeString(',');
      out.writeShort(0);
      out.writeShort(0);
      out.writeShort(_width);
      out.writeShort(_height);
      out.writeByte(0);

      //---------------------------------
      // Local Color Map

      //---------------------------------
      // Raster Data

      var lzwMinCodeSize = 2;
      var raster = getLZWRaster(lzwMinCodeSize);

      out.writeByte(lzwMinCodeSize);

      var offset = 0;

      while (raster.length - offset > 255) {
        out.writeByte(255);
        out.writeBytes(raster, offset, 255);
        offset += 255;
      }

      out.writeByte(raster.length - offset);
      out.writeBytes(raster, offset, raster.length - offset);
      out.writeByte(0x00);

      //---------------------------------
      // GIF Terminator
      out.writeString(';');
    };

    var bitOutputStream = function(out) {

      var _out = out;
      var _bitLength = 0;
      var _bitBuffer = 0;

      var _this = {};

      _this.write = function(data, length) {

        if ( (data >>> length) != 0) {
          throw 'length over';
        }

        while (_bitLength + length >= 8) {
          _out.writeByte(0xff & ( (data << _bitLength) | _bitBuffer) );
          length -= (8 - _bitLength);
          data >>>= (8 - _bitLength);
          _bitBuffer = 0;
          _bitLength = 0;
        }

        _bitBuffer = (data << _bitLength) | _bitBuffer;
        _bitLength = _bitLength + length;
      };

      _this.flush = function() {
        if (_bitLength > 0) {
          _out.writeByte(_bitBuffer);
        }
      };

      return _this;
    };

    var getLZWRaster = function(lzwMinCodeSize) {

      var clearCode = 1 << lzwMinCodeSize;
      var endCode = (1 << lzwMinCodeSize) + 1;
      var bitLength = lzwMinCodeSize + 1;

      // Setup LZWTable
      var table = lzwTable();

      for (var i = 0; i < clearCode; i += 1) {
        table.add(String.fromCharCode(i) );
      }
      table.add(String.fromCharCode(clearCode) );
      table.add(String.fromCharCode(endCode) );

      var byteOut = byteArrayOutputStream();
      var bitOut = bitOutputStream(byteOut);

      // clear code
      bitOut.write(clearCode, bitLength);

      var dataIndex = 0;

      var s = String.fromCharCode(_data[dataIndex]);
      dataIndex += 1;

      while (dataIndex < _data.length) {

        var c = String.fromCharCode(_data[dataIndex]);
        dataIndex += 1;

        if (table.contains(s + c) ) {

          s = s + c;

        } else {

          bitOut.write(table.indexOf(s), bitLength);

          if (table.size() < 0xfff) {

            if (table.size() == (1 << bitLength) ) {
              bitLength += 1;
            }

            table.add(s + c);
          }

          s = c;
        }
      }

      bitOut.write(table.indexOf(s), bitLength);

      // end code
      bitOut.write(endCode, bitLength);

      bitOut.flush();

      return byteOut.toByteArray();
    };

    var lzwTable = function() {

      var _map = {};
      var _size = 0;

      var _this = {};

      _this.add = function(key) {
        if (_this.contains(key) ) {
          throw 'dup key:' + key;
        }
        _map[key] = _size;
        _size += 1;
      };

      _this.size = function() {
        return _size;
      };

      _this.indexOf = function(key) {
        return _map[key];
      };

      _this.contains = function(key) {
        return typeof _map[key] != 'undefined';
      };

      return _this;
    };

    return _this;
  };

  var createDataURL = function(width, height, getPixel) {
    var gif = gifImage(width, height);
    for (var y = 0; y < height; y += 1) {
      for (var x = 0; x < width; x += 1) {
        gif.setPixel(x, y, getPixel(x, y) );
      }
    }

    var b = byteArrayOutputStream();
    gif.write(b);

    var base64 = base64EncodeOutputStream();
    var bytes = b.toByteArray();
    for (var i = 0; i < bytes.length; i += 1) {
      base64.writeByte(bytes[i]);
    }
    base64.flush();

    return 'data:image/gif;base64,' + base64;
  };

  //---------------------------------------------------------------------
  // returns qrcode function.

  return qrcode;
}();

// multibyte support
!function() {

  qrcode.stringToBytesFuncs['UTF-8'] = function(s) {
    // http://stackoverflow.com/questions/18729405/how-to-convert-utf8-string-to-byte-array
    function toUTF8Array(str) {
      var utf8 = [];
      for (var i=0; i < str.length; i++) {
        var charcode = str.charCodeAt(i);
        if (charcode < 0x80) utf8.push(charcode);
        else if (charcode < 0x800) {
          utf8.push(0xc0 | (charcode >> 6),
              0x80 | (charcode & 0x3f));
        }
        else if (charcode < 0xd800 || charcode >= 0xe000) {
          utf8.push(0xe0 | (charcode >> 12),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
        // surrogate pair
        else {
          i++;
          // UTF-16 encodes 0x10000-0x10FFFF by
          // subtracting 0x10000 and splitting the
          // 20 bits of 0x0-0xFFFFF into two halves
          charcode = 0x10000 + (((charcode & 0x3ff)<<10)
            | (str.charCodeAt(i) & 0x3ff));
          utf8.push(0xf0 | (charcode >>18),
              0x80 | ((charcode>>12) & 0x3f),
              0x80 | ((charcode>>6) & 0x3f),
              0x80 | (charcode & 0x3f));
        }
      }
      return utf8;
    }
    return toUTF8Array(s);
  };

}();

(function (factory) {
  if (typeof define === 'function' && define.amd) {
      define([], factory);
  } else if (typeof exports === 'object') {
      module.exports = factory();
  }
}(function () {
    return qrcode;
}));
