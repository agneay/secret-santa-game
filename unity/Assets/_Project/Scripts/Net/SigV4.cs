using System;
using System.Collections.Generic;
using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace SecretSanta.Net
{
    /// <summary>
    /// Minimal AWS Signature Version 4 signer for JSON-RPC POST requests (e.g. Firehose PutRecordBatch).
    /// Uses only System.Security.Cryptography so it works on Mono, IL2CPP, Android, Windows, and WebGL.
    /// </summary>
    public static class SigV4
    {
        public static Dictionary<string, string> SignJsonPost(
            string host,
            string region,
            string service,
            string target,
            string body,
            string accessKeyId,
            string secretKey,
            string sessionToken,
            DateTime utcNow)
        {
            const string contentType = "application/x-amz-json-1.1";
            var amzDate = utcNow.ToString("yyyyMMddTHHmmssZ", CultureInfo.InvariantCulture);
            var dateStamp = utcNow.ToString("yyyyMMdd", CultureInfo.InvariantCulture);
            var payloadHash = Sha256Hex(Encoding.UTF8.GetBytes(body ?? ""));

            var canonicalHeaders = new StringBuilder()
                .Append("content-type:").Append(contentType).Append('\n')
                .Append("host:").Append(host).Append('\n')
                .Append("x-amz-date:").Append(amzDate).Append('\n');
            if (!string.IsNullOrEmpty(sessionToken))
                canonicalHeaders.Append("x-amz-security-token:").Append(sessionToken).Append('\n');
            canonicalHeaders.Append("x-amz-target:").Append(target).Append('\n');

            var signedHeaders = string.IsNullOrEmpty(sessionToken)
                ? "content-type;host;x-amz-date;x-amz-target"
                : "content-type;host;x-amz-date;x-amz-security-token;x-amz-target";

            var canonicalRequest =
                "POST\n/\n\n" +
                canonicalHeaders + "\n" +
                signedHeaders + "\n" +
                payloadHash;

            var scope = $"{dateStamp}/{region}/{service}/aws4_request";
            var stringToSign =
                "AWS4-HMAC-SHA256\n" +
                amzDate + "\n" +
                scope + "\n" +
                Sha256Hex(Encoding.UTF8.GetBytes(canonicalRequest));

            var kDate = HmacSha256(Encoding.UTF8.GetBytes("AWS4" + secretKey), dateStamp);
            var kRegion = HmacSha256(kDate, region);
            var kService = HmacSha256(kRegion, service);
            var kSigning = HmacSha256(kService, "aws4_request");
            var signature = ToHex(HmacSha256(kSigning, stringToSign));

            var headers = new Dictionary<string, string>
            {
                ["Content-Type"] = contentType,
                ["X-Amz-Date"] = amzDate,
                ["X-Amz-Target"] = target,
                ["Authorization"] = $"AWS4-HMAC-SHA256 Credential={accessKeyId}/{scope}, SignedHeaders={signedHeaders}, Signature={signature}"
            };
            if (!string.IsNullOrEmpty(sessionToken))
                headers["X-Amz-Security-Token"] = sessionToken;
            return headers;
        }

        static byte[] HmacSha256(byte[] key, string data)
        {
            using var hmac = new HMACSHA256(key);
            return hmac.ComputeHash(Encoding.UTF8.GetBytes(data));
        }

        static string Sha256Hex(byte[] data)
        {
            using var sha = SHA256.Create();
            return ToHex(sha.ComputeHash(data));
        }

        static string ToHex(byte[] bytes)
        {
            var sb = new StringBuilder(bytes.Length * 2);
            foreach (var b in bytes) sb.Append(b.ToString("x2"));
            return sb.ToString();
        }
    }
}
