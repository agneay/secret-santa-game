#if UNITY_WEBGL && !UNITY_EDITOR
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using AOT;

namespace SecretSanta.Net.WebSockets
{
    /// <summary>
    /// The browser's own WebSocket, called through Plugins/WebGL/SecretSantaWebSocket.jslib.
    /// Browser events already arrive on the main thread (WebGL has one thread).
    /// </summary>
    sealed class BrowserWebSocket : IWebSocket
    {
        delegate void IntCallback(int id);
        delegate void IntStringCallback(int id, IntPtr text);
        delegate void IntIntCallback(int id, int code);

        [DllImport("__Internal")] static extern void SsWs_SetCallbacks(IntCallback onOpen, IntStringCallback onMessage, IntStringCallback onError, IntIntCallback onClose);
        [DllImport("__Internal")] static extern int SsWs_Connect(string url, string subprotocol);
        [DllImport("__Internal")] static extern int SsWs_Send(int id, string text);
        [DllImport("__Internal")] static extern void SsWs_Close(int id);

        static readonly Dictionary<int, BrowserWebSocket> Sockets = new Dictionary<int, BrowserWebSocket>();
        static bool _callbacksSet;

        public event Action Opened;
        public event Action<string> MessageReceived;
        public event Action<string> Errored;
        public event Action<int> Closed;

        int _id = -1;
        bool _closedRaised;

        public void Connect(string url, string subprotocol)
        {
            if (!_callbacksSet)
            {
                SsWs_SetCallbacks(OnOpen, OnMessage, OnError, OnClose);
                _callbacksSet = true;
            }

            _id = SsWs_Connect(url, subprotocol ?? "");
            if (_id < 0)
            {
                Errored?.Invoke("The browser refused to open the WebSocket.");
                RaiseClosed(1006);
                return;
            }
            Sockets[_id] = this;
        }

        public void Send(string text)
        {
            if (_id >= 0) SsWs_Send(_id, text);
        }

        public void Close()
        {
            if (_id >= 0) SsWs_Close(_id);
            RaiseClosed(1000);
        }

        void RaiseClosed(int code)
        {
            if (_closedRaised) return;
            _closedRaised = true;
            if (_id >= 0) Sockets.Remove(_id);
            Closed?.Invoke(code);
        }

        [MonoPInvokeCallback(typeof(IntCallback))]
        static void OnOpen(int id)
        {
            if (Sockets.TryGetValue(id, out var s)) s.Opened?.Invoke();
        }

        [MonoPInvokeCallback(typeof(IntStringCallback))]
        static void OnMessage(int id, IntPtr text)
        {
            if (Sockets.TryGetValue(id, out var s)) s.MessageReceived?.Invoke(Marshal.PtrToStringUTF8(text));
        }

        [MonoPInvokeCallback(typeof(IntStringCallback))]
        static void OnError(int id, IntPtr text)
        {
            if (Sockets.TryGetValue(id, out var s)) s.Errored?.Invoke(Marshal.PtrToStringUTF8(text));
        }

        [MonoPInvokeCallback(typeof(IntIntCallback))]
        static void OnClose(int id, int code)
        {
            if (Sockets.TryGetValue(id, out var s)) s.RaiseClosed(code);
        }
    }
}
#endif
