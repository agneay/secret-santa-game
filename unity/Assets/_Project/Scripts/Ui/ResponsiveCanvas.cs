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
}
