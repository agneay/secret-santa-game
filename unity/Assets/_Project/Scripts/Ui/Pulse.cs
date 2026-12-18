using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>A slow heartbeat scale, for the one button that matters most on a screen.</summary>
    public sealed class Pulse : MonoBehaviour
    {
        public float amount = 0.035f;
        public float speed = 2.4f;

        RectTransform _inner;

        void Start()
        {
            // pulse the label and glow, not the button itself (ButtonSkin owns that scale)
            var text = GetComponentInChildren<Text>();
            if (text != null) _inner = text.rectTransform;
        }

        void Update()
        {
            if (_inner == null) return;
            var s = 1f + Mathf.Sin(Time.unscaledTime * speed) * amount * 2f;
            _inner.localScale = new Vector3(s, s, 1f);
        }
    }
}
