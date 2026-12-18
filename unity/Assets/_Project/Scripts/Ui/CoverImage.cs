using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Shows the backdrop painting like CSS "background-size: cover": it always fills the screen
    /// without stretching, cropping around a focus point (the cottage) on tall phone screens.
    /// Adds a slow Ken Burns drift and a little mouse parallax so the scene feels alive.
    /// </summary>
    [RequireComponent(typeof(Image))]
    public sealed class CoverImage : MonoBehaviour
    {
        [Tooltip("Point of the picture to keep in view, 0..1 from bottom-left.")]
        public Vector2 focus = new Vector2(0.68f, 0.55f);
        public float kenBurns = 0.05f;
        public float parallax = 16f;

        RectTransform _rect;
        Image _image;
        Vector2 _parallax;

        void Awake()
        {
            _rect = (RectTransform)transform;
            _image = GetComponent<Image>();
            _image.preserveAspect = false;
        }

        void LateUpdate()
        {
            var parent = _rect.parent as RectTransform;
            if (parent == null || _image.sprite == null) return;
            var area = parent.rect.size;
            var tex = _image.sprite.rect.size;
            if (area.x <= 0f || area.y <= 0f || tex.x <= 0f) return;

            var t = Time.unscaledTime;
            var zoom = 1.04f + kenBurns * (0.5f + 0.5f * Mathf.Sin(t * 0.045f));
            var scale = Mathf.Max(area.x / tex.x, area.y / tex.y) * zoom;
            var size = tex * scale;

            // keep the focus point near the centre, but never show an edge
            var slack = (size - area) * 0.5f;
            var want = new Vector2((0.5f - focus.x) * size.x, (0.5f - focus.y) * size.y);
            var mouse = new Vector2(Input.mousePosition.x / Mathf.Max(1, Screen.width) - 0.5f,
                Input.mousePosition.y / Mathf.Max(1, Screen.height) - 0.5f);
            _parallax = Vector2.Lerp(_parallax, -mouse * parallax, 1f - Mathf.Exp(-2.5f * Time.unscaledDeltaTime));
            var drift = new Vector2(Mathf.Sin(t * 0.031f), Mathf.Cos(t * 0.027f)) * (slack.magnitude > 1f ? 10f : 0f);
            var pos = want + _parallax + drift;
            pos.x = Mathf.Clamp(pos.x, -slack.x, slack.x);
            pos.y = Mathf.Clamp(pos.y, -slack.y, slack.y);

            _rect.anchorMin = _rect.anchorMax = _rect.pivot = new Vector2(0.5f, 0.5f);
            _rect.sizeDelta = size;
            _rect.anchoredPosition = pos;
        }
    }
}
