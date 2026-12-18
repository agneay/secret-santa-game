using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>Fire-and-forget particle: ballistic motion, spin, fade, then destroys itself.</summary>
    public sealed class FxParticle : MonoBehaviour
    {
        public Vector2 velocity;
        public float life = 1f, gravity, spin, drag, scaleFrom = 1f, scaleTo = 0.6f;
        float _age, _alpha = -1f;
        RectTransform _rect;
        Image _image;

        void Awake()
        {
            _rect = (RectTransform)transform;
            _image = GetComponent<Image>();
        }

        void Update()
        {
            if (_alpha < 0f) _alpha = _image.color.a;
            var dt = Time.unscaledDeltaTime;
            _age += dt;
            velocity.y -= gravity * dt;
            velocity *= 1f / (1f + drag * dt);
            _rect.anchoredPosition += velocity * dt;
            _rect.Rotate(0, 0, spin * dt);
            var t = Mathf.Clamp01(_age / life);
            _rect.localScale = Vector3.one * Mathf.Lerp(scaleFrom, scaleTo, t);
            var c = _image.color; c.a = _alpha * Mathf.Clamp01((1f - t) / 0.45f); _image.color = c;
            if (_age >= life) Destroy(gameObject);
        }
    }
}
