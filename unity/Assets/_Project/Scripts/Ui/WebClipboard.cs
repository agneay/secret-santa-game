#if UNITY_WEBGL && !UNITY_EDITOR
using System.Runtime.InteropServices;
#endif
using UnityEngine;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Copies text to the system clipboard on every platform. In WebGL the browser only allows it
    /// during a real click, so a button calls <see cref="ArmForRelease"/> on pointer-down (see
    /// <see cref="CopyOnPress"/>) and the copy happens on the browser's own pointer-up.
    /// </summary>
    public static class WebClipboard
    {
#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void SsClip_Arm(string text);
#endif

        /// <summary>WebGL: copy <paramref name="text"/> when the current press is released.</summary>
        public static void ArmForRelease(string text)
        {
            if (string.IsNullOrEmpty(text)) return;
#if UNITY_WEBGL && !UNITY_EDITOR
            SsClip_Arm(text);
#endif
        }

        /// <summary>Copies straight away (editor, desktop, Android). In WebGL the armed copy does the work.</summary>
        public static void Copy(string text)
        {
            if (string.IsNullOrEmpty(text)) return;
#if !UNITY_WEBGL || UNITY_EDITOR
            GUIUtility.systemCopyBuffer = text;
#endif
        }
    }
}
