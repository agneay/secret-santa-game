using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Makes scrolling discoverable: a slim thumb on the right edge that shows where you are (brighter
    /// while scrolling), soft shadows at the top/bottom edge whenever more content is hidden that way,
    /// and (optional) a bouncing chevron at the bottom while there's more below. Replaces Unity's
    /// near-invisible default scrollbar. Put it on the ScrollRect.
    /// </summary>
    [RequireComponent(typeof(ScrollRect))]
    public sealed class ScrollHints : MonoBehaviour
    {
        public bool chevron;
        public float edge = 30f;            // height of the edge shadows
        public Color shade = new Color(0.01f, 0.04f, 0.1f, 0.7f);

        ScrollRect _scroll;
        RectTransform _track, _thumb, _chevron;
        Image _thumbImage, _top, _bottom;
        Image[] _chevronParts;
        float _active, _lastPos;

        void Start()
        {
            _scroll = GetComponent<ScrollRect>();

            // retire the default scrollbar; ours is drawn below
            if (_scroll.verticalScrollbar != null)
            {
                var bar = _scroll.verticalScrollbar.gameObject;
                _scroll.verticalScrollbar = null;
                Destroy(bar);
                if (_scroll.viewport != null)
                {
                    var v = _scroll.viewport;
                    v.anchorMin = Vector2.zero;
                    v.anchorMax = Vector2.one;
                    v.offsetMin = v.offsetMax = Vector2.zero;
                }
            }

            var host = (RectTransform)transform;
            _top = Shade(host, "ScrollShadeTop", true);
            _bottom = Shade(host, "ScrollShadeBottom", false);

            _track = Rect(host, "ScrollTrack");
            _track.anchorMin = new Vector2(1f, 0f);
            _track.anchorMax = new Vector2(1f, 1f);
            _track.pivot = new Vector2(1f, 0.5f);
            _track.offsetMin = new Vector2(-10f, 10f);
            _track.offsetMax = new Vector2(-4f, -10f);
            var trackImage = _track.gameObject.AddComponent<Image>();
            trackImage.raycastTarget = false;
            var tr = _track.gameObject.AddComponent<RoundedImage>();
            tr.radius = 3f;
            tr.Apply();
            trackImage.color = new Color(0.8f, 0.92f, 1f, 0.08f);

            _thumb = Rect(_track, "ScrollThumb");
            _thumb.anchorMin = new Vector2(0f, 1f);
            _thumb.anchorMax = new Vector2(1f, 1f);
            _thumb.pivot = new Vector2(0.5f, 1f);
            _thumbImage = _thumb.gameObject.AddComponent<Image>();
            _thumbImage.raycastTarget = false;
            var th = _thumb.gameObject.AddComponent<RoundedImage>();
            th.radius = 3f;
            th.Apply();

            if (chevron) BuildChevron(host);
            _lastPos = _scroll.verticalNormalizedPosition;
        }

        void LateUpdate()
        {
            if (_scroll == null || _scroll.content == null || _scroll.viewport == null) return;
            var view = _scroll.viewport.rect.height;
            var content = _scroll.content.rect.height;
            var scrollable = content > view + 2f;

            // nothing to scroll: lock it (no rubber-band dragging of a single item), and snap to the top
            if (_scroll.vertical != scrollable)
            {
                _scroll.vertical = scrollable;
                if (!scrollable)
                {
                    _scroll.StopMovement();
                    _scroll.verticalNormalizedPosition = 1f;
                }
            }
            var pos = Mathf.Clamp01(_scroll.verticalNormalizedPosition); // 1 = top, 0 = bottom
            var dt = Time.unscaledDeltaTime;

            var moving = Mathf.Abs(pos - _lastPos) > 0.0005f;
            _lastPos = pos;
            _active = moving ? 1f : Mathf.MoveTowards(_active, 0f, dt * 1.2f);

            // thumb
            _track.gameObject.SetActive(scrollable);
            if (scrollable)
            {
                var trackH = _track.rect.height;
                var thumbH = Mathf.Max(32f, trackH * view / content);
                _thumb.sizeDelta = new Vector2(0f, thumbH);
                _thumb.anchoredPosition = new Vector2(0f, -(1f - pos) * (trackH - thumbH));
                _thumbImage.color = new Color(0.72f, 0.9f, 1f, Mathf.Lerp(0.42f, 0.9f, _active));
            }

            // edge shadows: show only on the side where content is hidden
            Fade(_top, scrollable ? Mathf.Clamp01((1f - pos) * content / edge) : 0f, dt);
            Fade(_bottom, scrollable ? Mathf.Clamp01(pos * content / edge) : 0f, dt);

            // "more below" chevron
            if (_chevron != null)
            {
                var show = scrollable && pos > 0.02f ? 1f : 0f;
                var a = Mathf.MoveTowards(_chevronParts[0].color.a, 0.85f * show, dt * 3f);
                foreach (var p in _chevronParts) p.color = new Color(1f, 0.9f, 0.6f, a);
                _chevron.anchoredPosition = new Vector2(0f, 22f + Mathf.Abs(Mathf.Sin(Time.unscaledTime * 3f)) * 7f);
            }
        }

        void Fade(Image image, float target, float dt)
        {
            var c = image.color;
            c.a = Mathf.MoveTowards(c.a, shade.a * target, dt * 4f);
            image.color = c;
        }

        Image Shade(RectTransform host, string name, bool top)
        {
            var rt = Rect(host, name);
            rt.anchorMin = new Vector2(0f, top ? 1f : 0f);
            rt.anchorMax = new Vector2(1f, top ? 1f : 0f);
            rt.pivot = new Vector2(0.5f, 0.5f);
            rt.sizeDelta = new Vector2(0f, edge);
            rt.anchoredPosition = new Vector2(0f, top ? -edge * 0.5f : edge * 0.5f);
            if (top) rt.localRotation = Quaternion.Euler(0f, 0f, 180f); // FadeUp is opaque at its bottom; flip for the top
            var image = rt.gameObject.AddComponent<Image>();
            image.sprite = UiShapes.FadeUp;
            image.raycastTarget = false;
            image.color = new Color(shade.r, shade.g, shade.b, 0f);
            return image;
        }

        void BuildChevron(RectTransform host)
        {
            _chevron = Rect(host, "MoreBelow");
            _chevron.anchorMin = _chevron.anchorMax = new Vector2(0.5f, 0f);
            _chevron.pivot = new Vector2(0.5f, 0.5f);
            _chevron.sizeDelta = new Vector2(40f, 20f);
            _chevronParts = new Image[2];
            for (var i = 0; i < 2; i++)
            {
                var arm = Rect(_chevron, "Arm" + i);
                arm.anchorMin = arm.anchorMax = new Vector2(0.5f, 0.5f);
                arm.sizeDelta = new Vector2(20f, 5f);
                arm.anchoredPosition = new Vector2(i == 0 ? -6.5f : 6.5f, 0f);
                arm.localRotation = Quaternion.Euler(0f, 0f, i == 0 ? -35f : 35f);
                var image = arm.gameObject.AddComponent<Image>();
                image.raycastTarget = false;
                var r = arm.gameObject.AddComponent<RoundedImage>();
                r.radius = 2.5f;
                r.Apply();
                image.color = new Color(1f, 0.9f, 0.6f, 0f);
                _chevronParts[i] = image;
            }
        }

        static RectTransform Rect(Transform parent, string name)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(LayoutElement));
            go.GetComponent<LayoutElement>().ignoreLayout = true;
            go.transform.SetParent(parent, false);
            return (RectTransform)go.transform;
        }
    }
}
