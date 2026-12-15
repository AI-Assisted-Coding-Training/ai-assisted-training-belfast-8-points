(function () {
  "use strict";

  var BACKEND = "wss://planning-poker-backend-ymq7.onrender.com/ws";
  var ROOM_RE = /^[a-z0-9]{4,32}(-[a-z0-9]{4,32})*$/;
  var SLOW_MS = 3000, TIMEOUT_MS = 20000;
  var MARK = "poker-was-in-room";

  var $ = function (id) { return document.getElementById(id); };
  var views = { landing: $("landing"), connecting: $("connecting"), room: $("room") };

  var session = null; // { roomId, name, ws, token, welcomed, userId, hostId, users, revealed, votes, myVote, timers, leaving }
  var counter = 0;

  function show(view) {
    Object.keys(views).forEach(function (k) { views[k].hidden = k !== view; });
    var h = view === "landing" ? $("landing-h") : view === "connecting" ? $("connecting-h") : $("room-h");
    h.focus();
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

  function closeSocket(s) {
    if (!s) return;
    clearTimers(s);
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
    show("landing");
  }

  function connect(roomId, name, isRejoin) {
    closeSocket(session);
    var s = session = { roomId: roomId, name: name, token: ++counter, welcomed: false, userId: null, hostId: null, users: [], revealed: false, votes: null, myVote: null, timers: [], leaving: false };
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
      s.hostId = msg.hostId;
      s.users = Array.isArray(msg.users) ? msg.users : [];
      s.revealed = msg.revealed === true;
      s.votes = s.revealed && msg.votes && typeof msg.votes === "object" ? msg.votes : null;
      if (s.revealed) {
        s.myVote = s.votes && s.userId ? (s.votes[s.userId] || null) : null;
      } else {
        var me = s.users.find(function (u) { return u.id === s.userId; });
        if (!me || !me.hasVoted) s.myVote = null;
      }
      renderRoster(prev);
      renderVoting();
    } else if (msg.type === "error") {
      showRoomNotice(typeof msg.message === "string" ? msg.message : "The service reported an error.");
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
    s.myVote = null;
    renderRoster([]);
    renderVoting();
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
    var seen = {}, out = {};
    users.forEach(function (u) { seen[u.name] = (seen[u.name] || 0) + 1; });
    var idx = {};
    users.forEach(function (u) {
      if (seen[u.name] > 1) { idx[u.name] = (idx[u.name] || 0) + 1; out[u.id] = u.name + " (" + idx[u.name] + ")"; }
      else out[u.id] = u.name;
    });
    return out;
  }

  function renderRoster(prev) {
    var s = session;
    if (!s) return;
    var names = labels(s.users);
    var list = $("roster");
    list.textContent = "";
    s.users.forEach(function (u) {
      var li = document.createElement("li");
      var av = document.createElement("span");
      av.className = "avatar";
      av.setAttribute("aria-hidden", "true");
      av.textContent = Array.from(String(names[u.id]))[0] || "?";
      li.appendChild(av);
      var nm = document.createElement("span");
      nm.textContent = String(names[u.id]);
      li.appendChild(nm);
      if (u.id === s.userId) li.appendChild(badge("You", "badge you"));
      if (u.id === s.hostId) li.appendChild(badge("Host", "badge"));
      if (!s.revealed && u.hasVoted) li.appendChild(badge("Voted", "badge voted"));
      list.appendChild(li);
    });
    $("count").textContent = s.users.length;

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

  function badge(text, cls) {
    var b = document.createElement("span");
    b.className = cls;
    b.textContent = text;
    return b;
  }

  var CARD_VALUES = ["1", "2", "3", "5", "8", "13", "21", "?"];

  function send(type, value) {
    if (!session || !session.ws || session.ws.readyState !== WebSocket.OPEN) {
      showRoomNotice("You are disconnected. Rejoin the room before trying that action.");
      return;
    }
    var msg = { type: type };
    if (value !== undefined) msg.value = value;
    if (type === "vote") {
      session.myVote = value;
      renderVoting();
    }
    session.ws.send(JSON.stringify(msg));
  }

  function renderVoting() {
    var s = session;
    if (!s || !$("cards")) return;
    var isHost = s.userId && s.userId === s.hostId;
    var cards = $("cards");
    cards.textContent = "";
    CARD_VALUES.forEach(function (value) {
      var button = document.createElement("button");
      button.type = "button";
      button.className = "card" + (s.myVote === value && !s.revealed ? " selected" : "");
      button.textContent = value;
      button.setAttribute("aria-label", value === "?" ? "Unknown estimate" : value + " points");
      button.setAttribute("aria-pressed", s.myVote === value && !s.revealed ? "true" : "false");
      button.disabled = s.revealed || !s.welcomed;
      button.addEventListener("click", function () { send("vote", value); });
      cards.appendChild(button);
    });
    $("voting-help").textContent = s.revealed
      ? "Estimates are revealed. Start a new round to vote again."
      : "Choose a card. You can change it until the host reveals the estimates.";
    $("vote-status").textContent = s.revealed
      ? "Your estimate: " + (s.myVote || "not submitted") + "."
      : s.myVote ? "Your estimate is hidden from the room." : "No estimate submitted yet.";
    $("host-actions").hidden = !isHost;
    $("reveal-btn").hidden = s.revealed;
    $("reset-btn").hidden = !s.revealed;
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
  $("cancel-btn").addEventListener("click", function () { showLanding(); });
  $("leave-btn").addEventListener("click", function () { setMark(null); showLanding("You left the room."); });
  $("rejoin-btn").addEventListener("click", function () {
    if (session) connect(session.roomId, session.name, true);
  });
  $("reveal-btn").addEventListener("click", function () { send("reveal"); });
  $("reset-btn").addEventListener("click", function () { send("reset"); });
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
