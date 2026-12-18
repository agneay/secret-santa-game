using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Picks the canvas reference size by orientation. Landscape designs against 1920x1080;
    /// portrait against 1080x1920 matched on width, so a phone held upright gets a tall,
    /// readable layout instead of a shrunken desktop one.
    /// </summary>
    [RequireComponent(typeof(CanvasScaler))]
    public sealed class ResponsiveCanvas : MonoBehaviour
    {
        public static bool IsPortrait { get; private set; }

        CanvasScaler _scaler;
        Canvas _canvas;
        Vector2 _lastSize;

        void Awake()
        {
            _scaler = GetComponent<CanvasScaler>();
            _canvas = GetComponent<Canvas>();
            Apply();
        }

        // the canvas's own pixel size: the screen, or a render texture when capturing snapshots
        Vector2 PixelSize
        {
            get
            {
                var r = _canvas != null ? _canvas.pixelRect : new Rect(0, 0, Screen.width, Screen.height);
                return r.width > 0f ? r.size : new Vector2(Screen.width, Screen.height);
            }
        }

        void Update()
        {
            if (PixelSize != _lastSize) Apply();
        }

        void Apply()
        {
            _lastSize = PixelSize;
            var aspect = _lastSize.x / Mathf.Max(1f, _lastSize.y);
            IsPortrait = aspect < 0.95f;
            _scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            _scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            if (IsPortrait)
            {
                _scaler.referenceResolution = new Vector2(1080f, 1920f);
                _scaler.matchWidthOrHeight = 0f;
            }
            else
            {
                _scaler.referenceResolution = new Vector2(1920f, 1080f);
                // very wide or very short windows follow height so text never gets huge
                _scaler.matchWidthOrHeight = aspect > 2f ? 1f : 0.5f;
            }
        }
    }

    /// <summary>
    /// A layout group that lays children out in a row while it is wide enough, and stacks them in
    /// a column below <see cref="stackBelowWidth"/>. One component instead of two, so rows of
    /// buttons and side-by-side cards reflow on phones instead of squashing or overlapping.
    /// </summary>
    [AddComponentMenu("Layout/Secret Santa Adaptive Layout Group")]
    public sealed class AdaptiveLayoutGroup : HorizontalOrVerticalLayoutGroup
    {
        [Tooltip("Below this width (canvas units) the children stack vertically.")]
        public float stackBelowWidth = 700f;
        [Tooltip("Stack whatever the width (for testing).")]
        public bool alwaysStack;

        bool _stacked;

        public bool IsStacked => _stacked;

        bool Decide()
        {
            var w = rectTransform.rect.width;
            // a little hysteresis so a width right at the threshold doesn't flicker
            if (alwaysStack) _stacked = true;
            else if (w > 0f) _stacked = _stacked ? w < stackBelowWidth + 8f : w < stackBelowWidth;
            return _stacked;
        }

        public override void CalculateLayoutInputHorizontal()
        {
            base.CalculateLayoutInputHorizontal();
            CalcAlongAxis(0, Decide());
        }

        public override void CalculateLayoutInputVertical() => CalcAlongAxis(1, _stacked);
        public override void SetLayoutHorizontal() => SetChildrenAlongAxis(0, _stacked);
        public override void SetLayoutVertical() => SetChildrenAlongAxis(1, _stacked);

        protected override void OnRectTransformDimensionsChange()
        {
            base.OnRectTransformDimensionsChange();
            var before = _stacked;
            if (isActiveAndEnabled && Decide() != before) SetDirty();
        }
    }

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

    /// <summary>
    /// For the content of a vertical ScrollRect: as tall as the viewport when everything fits
    /// (so cards can fill the screen), taller and scrollable when it doesn't.
    /// </summary>
    public sealed class FillViewport : UIBehaviour, ILayoutSelfController
    {
        public RectTransform viewport;

        RectTransform Rect => (RectTransform)transform;

        public void SetLayoutHorizontal() { }

        public void SetLayoutVertical()
        {
            if (viewport == null) return;
            var preferred = LayoutUtility.GetPreferredHeight(Rect);
            var h = Mathf.Max(viewport.rect.height, preferred);
            Rect.SetSizeWithCurrentAnchors(RectTransform.Axis.Vertical, h);
        }

        void LateUpdate()
        {
            // the viewport can change size without telling us (window resize, rotation)
            if (viewport == null) return;
            var want = Mathf.Max(viewport.rect.height, LayoutUtility.GetPreferredHeight(Rect));
            if (Mathf.Abs(Rect.rect.height - want) > 0.5f) LayoutRebuilder.MarkLayoutForRebuild(Rect);
        }
    }

    /// <summary>Hides a piece of UI (and frees its layout space) when its parent is narrower than a width.</summary>
    public sealed class ShowAboveWidth : MonoBehaviour
    {
        public float minParentWidth = 1200f;

        CanvasGroup _group;
        LayoutElement _layout;

        void Awake()
        {
            _group = GetComponent<CanvasGroup>();
            if (_group == null) _group = gameObject.AddComponent<CanvasGroup>();
            _layout = GetComponent<LayoutElement>();
            if (_layout == null) _layout = gameObject.AddComponent<LayoutElement>();
        }

        void LateUpdate()
        {
            var parent = transform.parent as RectTransform;
            if (parent == null) return;
            var show = parent.rect.width >= minParentWidth;
            if (_layout.ignoreLayout == !show) return;
            _layout.ignoreLayout = !show;
            _group.alpha = show ? 1f : 0f;
            _group.blocksRaycasts = show;
            LayoutRebuilder.MarkLayoutForRebuild(parent);
        }
    }

    /// <summary>Scales a bottom-corner widget (the music player) down on small canvases.</summary>
    public sealed class DockScaler : MonoBehaviour
    {
        public float fullSizeWidth = 1500f;
        public float minScale = 0.72f;

        void LateUpdate()
        {
            var canvas = transform.parent as RectTransform;
            if (canvas == null) return;
            var s = Mathf.Clamp(canvas.rect.width / fullSizeWidth, minScale, 1f);
            if (!Mathf.Approximately(transform.localScale.x, s)) transform.localScale = new Vector3(s, s, 1f);
        }
    }
}
