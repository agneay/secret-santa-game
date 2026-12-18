using System;

namespace SecretSanta.Net.WebSockets
{
    /// <summary>
    /// A text-only WebSocket. Every event is raised on the Unity main thread.
    /// </summary>
    public interface IWebSocket
    {
        event Action Opened;
        event Action<string> MessageReceived;
        event Action<string> Errored;
        /// <summary>Raised once, after the socket is closed for any reason. The argument is the close code.</summary>
        event Action<int> Closed;

        void Connect(string url, string subprotocol);
        void Send(string text);
        void Close();
    }

    public static class WebSocketFactory
    {
        /// <summary>
        /// WebGL player: the browser's WebSocket through a .jslib (System.Net.WebSockets does not work there).
        /// Editor, Android and desktop: System.Net.WebSockets.ClientWebSocket.
        /// </summary>
        public static IWebSocket Create()
        {
#if UNITY_WEBGL && !UNITY_EDITOR
            return new BrowserWebSocket();
#else
            return new DotNetWebSocket();
#endif
        }
    }
}
