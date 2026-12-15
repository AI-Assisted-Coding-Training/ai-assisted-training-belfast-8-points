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

  function clearCelebration(s) {
    if (s && s.celebrationTimer) {
      clearTimeout(s.celebrationTimer);
      s.celebrationTimer = null;
    }
    $("celebration").hidden = true;
    $("celebration-value").textContent = "";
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
    s.celebrationTimer = setTimeout(function () {
      if (session === s) clearCelebration(s);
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
      s.celebrationRevealed = false;
      clearCelebration(s);
      return;
    }
    if (!s.celebrationRevealed) {
      var value = unanimousNumericVote(msg);
      if (value !== null) showCelebration(s, value);
    }
    s.celebrationRevealed = true;
  }

  function renderRoomHeader() {
    if (!session) return;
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
