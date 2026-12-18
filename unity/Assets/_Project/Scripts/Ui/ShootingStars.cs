using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Now and then a shooting star streaks across the upper sky, behind the cards.
    /// Put it on the canvas; it places its layer just above the WinterSky stars.
    /// </summary>
    public sealed class ShootingStars : MonoBehaviour
    {
        public Vector2 interval = new Vector2(4f, 10f);
        public float duration = 1.1f;

        sealed class Star
        {
            public RectTransform Root;
            public Image Trail, Head;
            public Vector2 From, To;
            public float Age, Length;
        }

        readonly List<Star> _stars = new List<Star>();
        RectTransform _canvas, _layer;
        float _next;

        void Start()
        {
            _canvas = (RectTransform)transform;
            _layer = IceFx.Layer(transform, "ShootingStars");
            var sky = transform.Find("SkyFx");
            _layer.SetSiblingIndex(sky != null ? sky.GetSiblingIndex() + 1 : Mathf.Min(1, transform.childCount - 1));
            _next = Time.unscaledTime + Random.Range(1.5f, 3.5f);
        }

        void Update()
        {
            if (_layer == null) return;
            if (Time.unscaledTime >= _next)
            {
                Spawn();
                _next = Time.unscaledTime + Random.Range(interval.x, interval.y);
            }

            for (var i = _stars.Count - 1; i >= 0; i--)
            {
                var s = _stars[i];
                s.Age += Time.unscaledDeltaTime;
                var p = Mathf.Clamp01(s.Age / duration);
                var eased = 1f - (1f - p) * (1f - p);
                s.Root.anchoredPosition = Vector2.Lerp(s.From, s.To, eased);
                var alpha = Mathf.Sin(p * Mathf.PI);
                s.Trail.rectTransform.sizeDelta = new Vector2(s.Length * (0.35f + 0.65f * Mathf.Sin(p * Mathf.PI * 0.5f + 0.2f)), 3f);
                s.Trail.color = new Color(0.85f, 0.95f, 1f, 0.75f * alpha);
                s.Head.color = new Color(1f, 1f, 1f, alpha);
                if (p >= 1f)
                {
                    Destroy(s.Root.gameObject);
                    _stars.RemoveAt(i);
                }
            }
        }

        void Spawn()
        {
            var size = _canvas.rect.size;
            if (size.x < 10f) return;
            var leftToRight = Random.value < 0.65f;
            var angle = Random.Range(18f, 34f) * Mathf.Deg2Rad;
            var dir = new Vector2(leftToRight ? Mathf.Cos(angle) : -Mathf.Cos(angle), -Mathf.Sin(angle));
            var from = new Vector2(
                Random.Range(-0.45f, 0.25f) * size.x * (leftToRight ? 1f : -1f),
                Random.Range(0.22f, 0.47f) * size.y);
            var travel = Random.Range(0.3f, 0.5f) * size.x;

            var root = new GameObject("ShootingStar", typeof(RectTransform));
            root.transform.SetParent(_layer, false);
            var rt = (RectTransform)root.transform;
            rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = from;
            rt.localRotation = Quaternion.Euler(0f, 0f, Mathf.Atan2(dir.y, dir.x) * Mathf.Rad2Deg);

            var trail = Child(rt, "Trail", WinterSprites.Streak, new Vector2(1f, 0.5f), new Vector2(200f, 3f));
            var head = Child(rt, "Head", UiShapes.Dot, new Vector2(0.5f, 0.5f), new Vector2(14f, 14f));
            _stars.Add(new Star
            {
                Root = rt, Trail = trail, Head = head, From = from, To = from + dir * travel,
                Length = Random.Range(160f, 260f)
            });
        }

        static Image Child(RectTransform parent, string name, Sprite sprite, Vector2 pivot, Vector2 size)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(parent, false);
            var image = go.GetComponent<Image>();
            image.sprite = sprite;
            image.raycastTarget = false;
            image.color = new Color(1f, 1f, 1f, 0f);
            var r = image.rectTransform;
            r.anchorMin = r.anchorMax = new Vector2(0.5f, 0.5f);
            r.pivot = pivot;
            r.sizeDelta = size;
            r.anchoredPosition = Vector2.zero;
            return image;
        }
    }
}
