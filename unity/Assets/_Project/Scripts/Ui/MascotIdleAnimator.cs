using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Adds a friendly, WebGL-safe entrance and idle loop to a decorative UI mascot.
    /// It uses only unscaled time, so it still feels alive while menus are open.
    /// </summary>
    [RequireComponent(typeof(Image))]
    public sealed class MascotIdleAnimator : MonoBehaviour
    {
        [SerializeField] float entranceSeconds = 0.55f;
        [SerializeField] float bobPixels = 12f;
        [SerializeField] float bobSpeed = 1.65f;
        [SerializeField] float tiltDegrees = 2.25f;

        RectTransform _rect;
        Image _image;
        Vector2 _restPosition;
        float _startedAt;

        void Awake()
        {
            _rect = GetComponent<RectTransform>();
            _image = GetComponent<Image>();
            _restPosition = _rect.anchoredPosition;
            _startedAt = Time.unscaledTime;
        }

        void Update()
        {
            var elapsed = Time.unscaledTime - _startedAt;
            var progress = Mathf.Clamp01(elapsed / Mathf.Max(entranceSeconds, 0.01f));
            // A soft overshoot makes the mascot feel like it has popped into the screen.
            var pop = 1f + Mathf.Sin(progress * Mathf.PI) * 0.12f;
            var fade = _image.color;
            fade.a = progress;
            _image.color = fade;

            var t = Mathf.Max(0f, elapsed - entranceSeconds) * bobSpeed;
            _rect.localScale = Vector3.one * Mathf.Lerp(0.55f, pop, progress);
            _rect.anchoredPosition = _restPosition + Vector2.up * (Mathf.Sin(t) * bobPixels);
            _rect.localRotation = Quaternion.Euler(0, 0, Mathf.Sin(t * 0.7f) * tiltDegrees);
        }
    }
}
