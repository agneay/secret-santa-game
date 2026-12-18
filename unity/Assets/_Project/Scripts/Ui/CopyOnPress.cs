using System;
using UnityEngine;
using UnityEngine.EventSystems;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Put on a "Copy" button: arms the WebGL clipboard on pointer-down so the copy happens
    /// inside the browser's click gesture. The button's onClick still runs as usual.
    /// </summary>
    public sealed class CopyOnPress : MonoBehaviour, IPointerDownHandler
    {
        public Func<string> getText;

        public void OnPointerDown(PointerEventData eventData)
        {
            var text = getText?.Invoke();
            if (!string.IsNullOrEmpty(text)) WebClipboard.ArmForRelease(text);
        }
    }
}
