using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Springs an element in (scale with a little overshoot, plus a fade) when it is enabled.
    /// With <see cref="sparkle"/> set, a ring of gold and ice sparkles bursts out of it as well,
    /// which is how a newly joined member announces themselves.
    /// </summary>
    public sealed class PopIn : MonoBehaviour
    {
        public float delay;
        public float duration = 0.45f;
        public bool sparkle;

        sealed class Spark
        {
            public RectTransform Rect;
            public Image Image;
            public Vector2 Velocity;
            public float Life, Age;
        }

        static readonly Color[] SparkColours =
        {
            new Color(1f, 0.86f, 0.45f), new Color(0.6f, 0.9f, 1f), Color.white, new Color(1f, 0.45f, 0.5f)
        };

        readonly List<Spark> _sparks = new List<Spark>();
        CanvasGroup _group;
        float _t;
        bool _burst;

        void OnEnable()
        {
            _group = GetComponent<CanvasGroup>();
            if (_group == null) _group = gameObject.AddComponent<CanvasGroup>();
            _t = -delay;
            _burst = false;
            Apply(0f);
        }

        void Update()
        {
            var dt = Time.unscaledDeltaTime;
            _t += dt;
            var p = Mathf.Clamp01(_t / duration);
            Apply(p);
            if (sparkle && !_burst && p > 0.3f)
            {
                _burst = true;
                Burst();
            }

            for (var i = _sparks.Count - 1; i >= 0; i--)
            {
                var s = _sparks[i];
                s.Age += dt;
                s.Velocity *= Mathf.Exp(-3.2f * dt);
                s.Rect.anchoredPosition += s.Velocity * dt;
                var k = Mathf.Clamp01(s.Age / s.Life);
                var c = s.Image.color;
                c.a = 1f - k * k;
                s.Image.color = c;
                if (k >= 1f)
                {
                    Destroy(s.Rect.gameObject);
                    _sparks.RemoveAt(i);
                }
            }

            if (p >= 1f && _sparks.Count == 0 && (!sparkle || _burst)) enabled = false;
        }

        void Apply(float p)
        {
            if (p <= 0f)
            {
                transform.localScale = new Vector3(0.6f, 0.6f, 1f);
                _group.alpha = 0f;
                return;
            }
            const float c1 = 1.70158f, c3 = c1 + 1f;
            var q = p - 1f;
            var e = 1f + c3 * q * q * q + c1 * q * q; // ease-out-back
            var s = Mathf.LerpUnclamped(0.6f, 1f, e);
            transform.localScale = new Vector3(s, s, 1f);
            _group.alpha = Mathf.Clamp01(p * 2.2f);
        }

        void Burst()
        {
            var rect = ((RectTransform)transform).rect;
            for (var i = 0; i < 16; i++)
            {
                var go = new GameObject("Sparkle", typeof(RectTransform), typeof(Image), typeof(LayoutElement));
                go.GetComponent<LayoutElement>().ignoreLayout = true;
                go.transform.SetParent(transform, false);
                var image = go.GetComponent<Image>();
                image.sprite = i % 3 == 0 ? WinterSprites.Snowflake : UiShapes.Dot;
                image.color = SparkColours[i % SparkColours.Length];
                image.raycastTarget = false;
                var rt = image.rectTransform;
                rt.anchorMin = rt.anchorMax = new Vector2(0f, 0.5f);
                var size = Random.Range(8f, i % 3 == 0 ? 22f : 14f);
                rt.sizeDelta = new Vector2(size, size);
                rt.anchoredPosition = new Vector2(34f, 0f); // from the avatar
                var a = (i / 16f) * Mathf.PI * 2f + Random.Range(-0.2f, 0.2f);
                var speed = Random.Range(140f, 320f);
                _sparks.Add(new Spark
                {
                    Rect = rt, Image = image,
                    Velocity = new Vector2(Mathf.Cos(a) * speed * Mathf.Max(1f, rect.width / 300f), Mathf.Sin(a) * speed * 0.6f),
                    Life = Random.Range(0.6f, 1.1f)
                });
            }
        }

        void OnDisable()
        {
            transform.localScale = Vector3.one;
            if (_group != null) _group.alpha = 1f;
            foreach (var s in _sparks)
                if (s.Rect != null) Destroy(s.Rect.gameObject);
            _sparks.Clear();
        }
    }
}
