// Browser WebSocket bridge for BrowserWebSocket.cs (WebGL builds only).
// Text frames only: AppSync real-time sends JSON text.
var SecretSantaWebSocket = {
  $ssws: {
    sockets: {},
    nextId: 1,
    onOpen: 0,
    onMessage: 0,
    onError: 0,
    onClose: 0,
    toHeap: function (text) {
      var size = lengthBytesUTF8(text) + 1;
      var ptr = _malloc(size);
      stringToUTF8(text, ptr, size);
      return ptr;
    }
  },

  SsWs_SetCallbacks: function (onOpen, onMessage, onError, onClose) {
    ssws.onOpen = onOpen;
    ssws.onMessage = onMessage;
    ssws.onError = onError;
    ssws.onClose = onClose;
  },

  SsWs_Connect: function (urlPtr, protocolPtr) {
    var url = UTF8ToString(urlPtr);
    var protocol = UTF8ToString(protocolPtr);
    var id = ssws.nextId++;
    var ws;
    try {
      ws = protocol ? new WebSocket(url, [protocol]) : new WebSocket(url);
    } catch (e) {
      console.error("[SecretSantaWebSocket] " + e);
      return -1;
    }
    ssws.sockets[id] = ws;

    ws.onopen = function () {
      {{{ makeDynCall('vi', 'ssws.onOpen') }}}(id);
    };
    ws.onmessage = function (ev) {
      if (typeof ev.data !== "string") return;
      var ptr = ssws.toHeap(ev.data);
      {{{ makeDynCall('vii', 'ssws.onMessage') }}}(id, ptr);
      _free(ptr);
    };
    ws.onerror = function () {
      var ptr = ssws.toHeap("WebSocket error");
      {{{ makeDynCall('vii', 'ssws.onError') }}}(id, ptr);
      _free(ptr);
    };
    ws.onclose = function (ev) {
      delete ssws.sockets[id];
      {{{ makeDynCall('vii', 'ssws.onClose') }}}(id, ev.code);
    };
    return id;
  },

  SsWs_Send: function (id, textPtr) {
    var ws = ssws.sockets[id];
    if (!ws || ws.readyState !== 1) return 0;
    ws.send(UTF8ToString(textPtr));
    return 1;
  },

  SsWs_Close: function (id) {
    var ws = ssws.sockets[id];
    if (!ws) return;
    try { ws.close(1000, "bye"); } catch (e) { }
  }
};

autoAddDeps(SecretSantaWebSocket, "$ssws");
mergeInto(LibraryManager.library, SecretSantaWebSocket);
