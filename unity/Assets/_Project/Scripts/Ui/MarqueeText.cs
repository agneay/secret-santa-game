using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Keeps a one-line Text inside its box: the text sits in a clipping mask, and when it is wider
    /// than the box it glides left to show the end, pauses, and glides back. Short text just sits still.
    /// Use <see cref="Wrap"/> on an already placed Text.
    /// </summary>
    public sealed class MarqueeText : MonoBehaviour
    {
        public float speed = 28f;   // canvas units per second
        public float pause = 1.6f;  // seconds at each end

        const float Pad = 8f;       // clip padding each side; the soft edge lives here

        Text _text;
        RectTransform _clip, _rt;
        string _last;
        float _t;

        /// <summary>
        /// Puts <paramref name="text"/> inside a clip with the text's current rect, and makes it scroll
        /// when it doesn't fit. Returns the clip (move or resize that from now on, not the text).
        /// </summary>
        public static RectTransform Wrap(Text text)
        {
            var rt = text.rectTransform;
            var clipGo = new GameObject(text.name + "Clip", typeof(RectTransform), typeof(RectMask2D));
            var clip = (RectTransform)clipGo.transform;
            clip.SetParent(rt.parent, false);
            clip.SetSiblingIndex(rt.GetSiblingIndex());
            clip.anchorMin = rt.anchorMin;
            clip.anchorMax = rt.anchorMax;
            clip.pivot = rt.pivot;
            // a little wider than the text's box, so the soft edge fades only the padding, never a letter
            clip.sizeDelta = rt.sizeDelta + new Vector2(Pad * 2f, 0f);
            clip.anchoredPosition = rt.anchoredPosition - new Vector2(Pad, 0f);
            clipGo.GetComponent<RectMask2D>().softness = new Vector2Int((int)Pad, 0);

            rt.SetParent(clip, false);
            rt.anchorMin = new Vector2(0f, 0f);
            rt.anchorMax = new Vector2(0f, 1f);
            rt.pivot = new Vector2(0f, 0.5f);
            rt.anchoredPosition = new Vector2(Pad, 0f);
            rt.sizeDelta = new Vector2(clip.sizeDelta.x - Pad * 2f, 0f);
            text.horizontalOverflow = HorizontalWrapMode.Overflow;
            text.verticalOverflow = VerticalWrapMode.Truncate;
            text.resizeTextForBestFit = false;
            text.alignment = TextAnchor.MiddleLeft;

            var m = text.gameObject.AddComponent<MarqueeText>();
            m._text = text;
            m._clip = clip;
            m._rt = rt;
            return clip;
        }

        void LateUpdate()
        {
            if (_text == null || _clip == null) return;
            if (_text.text != _last)
            {
                _last = _text.text;
                _t = 0f;
            }
            var box = _clip.rect.width - Pad * 2f;
            var width = _text.preferredWidth;
            _rt.sizeDelta = new Vector2(Mathf.Max(box, width), 0f);
            var overflow = width - box;
            if (overflow <= 1f)
            {
                _rt.anchoredPosition = new Vector2(Pad, 0f);
                return;
            }

            // pause · glide to the end · pause · glide back, on repeat
            var travel = overflow / Mathf.Max(1f, speed);
            var cycle = pause * 2f + travel * 2f;
            _t = (_t + Time.unscaledDeltaTime) % cycle;
            float p;
            if (_t < pause) p = 0f;
            else if (_t < pause + travel) p = (_t - pause) / travel;
            else if (_t < pause * 2f + travel) p = 1f;
            else p = 1f - (_t - pause * 2f - travel) / travel;
            p = p * p * (3f - 2f * p);
            _rt.anchoredPosition = new Vector2(Pad - overflow * p, 0f);
        }
    }
}
