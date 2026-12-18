using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Holds a centred card: keeps it at most <see cref="maxWidth"/> wide with a margin on narrow
    /// screens, and scales it down (never below <see cref="minScale"/>) when it is taller than the
    /// screen, so nothing is cut off. With <see cref="fillHeight"/> the card also takes the
    /// available height up to <see cref="maxHeight"/>. Put it on a full-screen parent of the card.
    /// </summary>
    public sealed class ResponsiveFrame : MonoBehaviour
    {
        public RectTransform card;
        public float maxWidth = 760f;
        public float margin = 40f;
        [Tooltip("Space kept free at the bottom (for the music player).")]
        public float bottomReserve = 0f;
        public float topReserve = 0f;
        public bool fillHeight;
        public float maxHeight = 900f;
        [Range(0.4f, 1f)] public float minScale = 0.55f;

        RectTransform _rect;

        void Awake() => _rect = (RectTransform)transform;

        void LateUpdate()
        {
            if (card == null) return;
            var parent = _rect.parent as RectTransform;
            if (parent == null) return;
            var area = parent.rect;
            var availW = area.width - margin * 2f;
            var availH = area.height - margin * 2f - bottomReserve - topReserve;
            if (availW <= 0f || availH <= 0f) return;

            // the frame covers the free area (above the reserved strips)
            _rect.anchorMin = Vector2.zero;
            _rect.anchorMax = Vector2.one;
            _rect.pivot = new Vector2(0.5f, 0.5f);
            _rect.offsetMin = new Vector2(0f, bottomReserve);
            _rect.offsetMax = new Vector2(0f, -topReserve);

            card.anchorMin = card.anchorMax = card.pivot = new Vector2(0.5f, 0.5f);
            var w = Mathf.Min(maxWidth, availW);
            var h = fillHeight ? Mathf.Min(maxHeight, availH) : card.rect.height;
            if (fillHeight) card.sizeDelta = new Vector2(w, h);
            else if (!Mathf.Approximately(card.sizeDelta.x, w)) card.sizeDelta = new Vector2(w, card.sizeDelta.y);

            var s = h > availH ? Mathf.Max(minScale, availH / h) : 1f;
            if (!Mathf.Approximately(_rect.localScale.x, s)) _rect.localScale = new Vector3(s, s, 1f);
        }
    }
}
