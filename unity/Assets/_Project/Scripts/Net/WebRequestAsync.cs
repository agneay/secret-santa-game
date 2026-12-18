using System.Collections.Generic;
using System.Text;
using System.Threading.Tasks;
using UnityEngine.Networking;

namespace SecretSanta.Net
{
    public readonly struct HttpResponse
    {
        public readonly long Status;   // 0 means the request never got an HTTP answer
        public readonly string Body;
        public readonly string Error;

        public HttpResponse(long status, string body, string error)
        {
            Status = status;
            Body = body;
            Error = error;
        }

        public bool IsNetworkError => Status == 0;
    }

    /// <summary>
    /// async/await over UnityWebRequest. Uses no threads and no Task.Delay,
    /// so it behaves the same on WebGL (browser fetch) and Android.
    /// </summary>
    public static class WebRequestAsync
    {
        public static Task<HttpResponse> PostJsonAsync(
            string url, string json, IReadOnlyDictionary<string, string> headers, int timeoutSeconds = 20)
        {
            var tcs = new TaskCompletionSource<HttpResponse>();
            var req = new UnityWebRequest(url, UnityWebRequest.kHttpVerbPOST)
            {
                uploadHandler = new UploadHandlerRaw(Encoding.UTF8.GetBytes(json ?? "{}")),
                downloadHandler = new DownloadHandlerBuffer(),
                timeout = timeoutSeconds
            };

            if (headers != null)
                foreach (var h in headers)
                    req.SetRequestHeader(h.Key, h.Value);

            var op = req.SendWebRequest();
            op.completed += _ =>
            {
                var ok = req.result == UnityWebRequest.Result.Success;
                var resp = new HttpResponse(req.responseCode, req.downloadHandler?.text, ok ? null : req.error);
                req.Dispose();
                tcs.TrySetResult(resp);
            };
            return tcs.Task;
        }
    }
}
