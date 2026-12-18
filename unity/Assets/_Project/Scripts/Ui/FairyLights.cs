using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// A string of twinkling fairy lights that hangs in scallops under the bottom edge of its
    /// RectTransform (e.g. the top bar). A soft wave of brightness chases along the string.
    /// Everything is generated at runtime and rebuilt when the width changes.
    /// </summary>
    [RequireComponent(typeof(RectTransform))]
    public sealed class FairyLights : MonoBehaviour
    {
        public float spacing = 54f;
        public float sag = 16f;
        public float bulbSize = 13f;
        public float drop = 2f;

        static readonly Color[] Colours =
        {
            new Color(1f, 0.32f, 0.36f), new Color(1f, 0.82f, 0.36f), new Color(0.38f, 0.95f, 0.55f),
            new Color(0.42f, 0.72f, 1f), new Color(1f, 0.55f, 0.85f)
        };

        struct Bulb
        {
            public Image Core, Halo;
            public Color Colour;
            public float Phase, Speed;
        }

        readonly List<Bulb> _bulbs = new List<Bulb>();
        readonly List<GameObject> _spawned = new List<GameObject>();
        RectTransform _rect, _layer;
        float _builtWidth = -1f;

        void Awake()
        {
            _rect = (RectTransform)transform;
            var go = new GameObject("FairyLightString", typeof(RectTransform), typeof(LayoutElement));
            go.GetComponent<LayoutElement>().ignoreLayout = true;
            go.transform.SetParent(transform, false);
            _layer = (RectTransform)go.transform;
            _layer.anchorMin = new Vector2(0f, 0f);
            _layer.anchorMax = new Vector2(1f, 0f);
            _layer.pivot = new Vector2(0.5f, 1f);
            _layer.sizeDelta = new Vector2(0f, sag + bulbSize * 3f);
            _layer.anchoredPosition = new Vector2(0f, drop);
        }

        void LateUpdate()
        {
            var width = _rect.rect.width;
            if (width > 1f && Mathf.Abs(width - _builtWidth) > 1f) Build(width);

            var t = Time.unscaledTime;
            var chase = Mathf.Repeat(t * 0.35f, 1f);
            var n = _bulbs.Count;
            for (var i = 0; i < n; i++)
            {
                var b = _bulbs[i];
                var along = n > 1 ? i / (float)(n - 1) : 0f;
                var gap = Mathf.Abs(Mathf.Repeat(along - chase + 0.5f, 1f) - 0.5f);
                var wave = Mathf.Clamp01(1f - gap * 7f);
                var glow = Mathf.Clamp01(0.5f + 0.3f * Mathf.Sin(t * b.Speed + b.Phase) + 0.45f * wave);
                var core = Color.Lerp(b.Colour, Color.white, 0.15f + 0.35f * wave);
                core.a = 0.6f + 0.4f * glow;
                b.Core.color = core;
                b.Halo.color = new Color(b.Colour.r, b.Colour.g, b.Colour.b, 0.1f + 0.32f * glow);
                var s = 1f + 0.18f * wave;
                b.Core.rectTransform.localScale = new Vector3(s, s, 1f);
            }
        }

        void Build(float width)
        {
            _builtWidth = width;
            foreach (var go in _spawned)
                if (go != null) Destroy(go);
            _spawned.Clear();
            _bulbs.Clear();

            const float margin = 30f;
            var usable = Mathf.Max(10f, width - margin * 2f);
            var spans = Mathf.Max(1, Mathf.RoundToInt(usable / (spacing * 3f)));
            var spanWidth = usable / spans;

            for (var x = 0f; x <= usable; x += 7f)
            {
                var wire = Spawn("Wire", new Vector2(margin + x, -SagAt(x, spanWidth)), 4.5f);
                wire.color = new Color(0.06f, 0.14f, 0.1f, 0.9f);
            }

            var count = Mathf.Max(2, Mathf.FloorToInt(usable / spacing) + 1);
            for (var i = 0; i < count; i++)
            {
                var x = usable * i / (count - 1);
                var pos = new Vector2(margin + x, -(SagAt(x, spanWidth) + bulbSize * 0.55f));
                var halo = Spawn("Halo", pos, bulbSize * 3.4f);
                var core = Spawn("Bulb", pos, bulbSize);
                _bulbs.Add(new Bulb
                {
                    Core = core,
                    Halo = halo,
                    Colour = Colours[i % Colours.Length],
                    Phase = Random.Range(0f, 6.3f),
                    Speed = Random.Range(1.2f, 2.8f)
                });
            }
        }

        float SagAt(float x, float spanWidth) => sag * Mathf.Sin(Mathf.Repeat(x, spanWidth) / spanWidth * Mathf.PI);

        Image Spawn(string name, Vector2 pos, float size)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Image));
            go.transform.SetParent(_layer, false);
            _spawned.Add(go);
            var image = go.GetComponent<Image>();
            image.sprite = UiShapes.Dot;
            image.raycastTarget = false;
            var rt = image.rectTransform;
            rt.anchorMin = rt.anchorMax = new Vector2(0f, 1f);
            rt.pivot = new Vector2(0.5f, 0.5f);
            rt.sizeDelta = new Vector2(size, size);
            rt.anchoredPosition = pos;
            return image;
        }
    }
}
