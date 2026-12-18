#if !UNITY_WEBGL || UNITY_EDITOR
using System;
using System.IO;
using System.Net.WebSockets;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace SecretSanta.Net.WebSockets
{
    /// <summary>
    /// ClientWebSocket for the editor, Android and desktop. Receives on a background loop and
    /// hands every event to the main thread through MainThread.Post.
    /// </summary>
    sealed class DotNetWebSocket : IWebSocket
    {
        public event Action Opened;
        public event Action<string> MessageReceived;
        public event Action<string> Errored;
        public event Action<int> Closed;

        readonly CancellationTokenSource _cts = new CancellationTokenSource();
        readonly SemaphoreSlim _sendLock = new SemaphoreSlim(1, 1);   // ClientWebSocket allows one send at a time
        ClientWebSocket _ws;
        int _closedRaised;

        public void Connect(string url, string subprotocol)
        {
            _ws = new ClientWebSocket();
            if (!string.IsNullOrEmpty(subprotocol)) _ws.Options.AddSubProtocol(subprotocol);
            _ = RunAsync(new Uri(url));
        }

        async Task RunAsync(Uri uri)
        {
            var closeCode = 1006; // abnormal closure unless the server tells us otherwise
            try
            {
                await _ws.ConnectAsync(uri, _cts.Token).ConfigureAwait(false);
                MainThread.Post(() => Opened?.Invoke());

                var buffer = new byte[16 * 1024];
                using (var message = new MemoryStream())
                {
                    while (_ws.State == WebSocketState.Open && !_cts.IsCancellationRequested)
                    {
                        var result = await _ws.ReceiveAsync(new ArraySegment<byte>(buffer), _cts.Token).ConfigureAwait(false);
                        if (result.MessageType == WebSocketMessageType.Close)
                        {
                            closeCode = (int)(result.CloseStatus ?? WebSocketCloseStatus.NormalClosure);
                            break;
                        }

                        message.Write(buffer, 0, result.Count);
                        if (!result.EndOfMessage) continue;

                        var text = Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length);
                        message.SetLength(0);
                        if (result.MessageType == WebSocketMessageType.Text)
                            MainThread.Post(() => MessageReceived?.Invoke(text));
                    }
                }
            }
            catch (OperationCanceledException)
            {
                closeCode = 1000;
            }
            catch (Exception e)
            {
                var msg = e.InnerException?.Message ?? e.Message;
                MainThread.Post(() => Errored?.Invoke(msg));
            }

            RaiseClosed(closeCode);
        }

        public async void Send(string text)
        {
            if (_ws == null || _ws.State != WebSocketState.Open) return;
            var bytes = new ArraySegment<byte>(Encoding.UTF8.GetBytes(text));
            await _sendLock.WaitAsync().ConfigureAwait(false);
            try
            {
                await _ws.SendAsync(bytes, WebSocketMessageType.Text, true, _cts.Token).ConfigureAwait(false);
            }
            catch (Exception e)
            {
                if (!_cts.IsCancellationRequested)
                    MainThread.Post(() => Errored?.Invoke(e.Message));
            }
            finally
            {
                _sendLock.Release();
            }
        }

        public void Close()
        {
            if (_ws == null) return;
            if (_ws.State == WebSocketState.Open)
            {
                // Tell the server politely, then stop the receive loop either way
                _ws.CloseOutputAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None)
                   .ContinueWith(_ => _cts.Cancel());
            }
            else
            {
                _cts.Cancel();
            }
            RaiseClosed(1000);
        }

        void RaiseClosed(int code)
        {
            if (Interlocked.Exchange(ref _closedRaised, 1) == 1) return;
            MainThread.Post(() => Closed?.Invoke(code));
        }
    }
}
#endif
