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

    /// <summary>
    /// Everything that makes the night sky move: twinkling stars, a slow aurora, warm lantern and
    /// window glows that flicker on the painting, a vignette that keeps text readable, a garland
    /// of fairy lights across the top, and a few big snowflakes drifting near the corners.
    /// All generated at runtime: no textures to download, so the WebGL build stays small.
    /// </summary>
    public sealed class WinterSky : MonoBehaviour
    {
        public bool garland = true;
        public bool aurora = true;
        public int starCount = 46;

        // lantern and window positions on WinterWorkshop.png (0..1 from bottom-left)
        static readonly Vector3[] Lights =
        {
            new Vector3(0.142f, 0.745f, 1.3f),  // lantern hanging from the tree
            new Vector3(0.822f, 0.748f, 1.0f),  // round attic window
            new Vector3(0.756f, 0.527f, 0.8f),  // porch lamp left
            new Vector3(0.861f, 0.527f, 0.8f),  // porch lamp right
            new Vector3(0.664f, 0.362f, 0.7f),  // path lantern
            new Vector3(0.870f, 0.352f, 0.7f),  // path lantern
            new Vector3(0.680f, 0.540f, 1.1f),  // greenhouse windows
        };

        static readonly Color[] BulbColours =
        {
            new Color(1f, 0.32f, 0.36f), new Color(1f, 0.82f, 0.36f), new Color(0.38f, 0.95f, 0.55f),
            new Color(0.42f, 0.72f, 1f), new Color(1f, 0.55f, 0.85f)
        };

        struct Twinkler
        {
            public Graphic G;
            public float Base, Amp, Speed, Phase;
        }

        readonly List<Twinkler> _twinklers = new List<Twinkler>();
        readonly List<Twinkler> _bulbTwinklers = new List<Twinkler>();
        RectTransform _canvas, _garland, _drifters;
        RawImage[] _auroras;
        readonly List<RectTransform> _bulbs = new List<RectTransform>();
        readonly List<RectTransform> _wires = new List<RectTransform>();
        readonly List<(RectTransform rt, Vector2 at, float speed, float spin)> _flakes =
            new List<(RectTransform, Vector2, float, float)>();
        Vector2 _lastSize;

        void Awake()
        {
            _canvas = (RectTransform)transform;
            var backdrop = transform.Find("WinterWorkshopBackdrop");
            var index = backdrop != null ? backdrop.GetSiblingIndex() + 1 : 0;

            var sky = IceFx.Layer(transform, "SkyFx");
            sky.SetSiblingIndex(index++);
            BuildStars(sky);
            if (aurora) BuildAurora(sky);
            if (backdrop != null) BuildLanternGlows(backdrop);

            var vignette = IceFx.Layer(transform, "Vignette");
            vignette.SetSiblingIndex(index++);
            BuildVignette(vignette);

            _drifters = IceFx.Layer(transform, "Ornaments");
            _drifters.SetSiblingIndex(index++);
            BuildDrifters(_drifters);

            if (garland)
            {
                _garland = IceFx.Layer(transform, "FairyLights");
                _garland.SetSiblingIndex(index);
            }
        }

        // ---------- build ----------

        void BuildStars(RectTransform layer)
        {
            for (var i = 0; i < starCount; i++)
            {
                var img = IceFx.NewImage(layer, UiShapes.Dot, "Star");
                var rt = img.rectTransform;
                var at = new Vector2(Random.value, Random.Range(0.6f, 0.99f));
                rt.anchorMin = rt.anchorMax = at;
                var s = Random.Range(4f, 11f);
                rt.sizeDelta = new Vector2(s, s);
                img.color = new Color(0.9f, 0.95f, 1f, 0f);
                _twinklers.Add(new Twinkler
                {
                    G = img, Base = Random.Range(0.25f, 0.55f), Amp = Random.Range(0.2f, 0.45f),
                    Speed = Random.Range(0.8f, 2.6f), Phase = Random.value * 10f
                });
            }
        }

        void BuildAurora(RectTransform layer)
        {
            var tex = AuroraTexture();
            _auroras = new RawImage[2];
            var tints = new[] { new Color(0.35f, 1f, 0.78f, 0.2f), new Color(0.62f, 0.5f, 1f, 0.14f) };
            for (var i = 0; i < 2; i++)
            {
                var go = new GameObject("Aurora" + i, typeof(RectTransform), typeof(RawImage));
                go.transform.SetParent(layer, false);
                var raw = go.GetComponent<RawImage>();
                raw.texture = tex;
                raw.color = tints[i];
                raw.raycastTarget = false;
                var rt = raw.rectTransform;
                rt.anchorMin = new Vector2(-0.1f, i == 0 ? 0.55f : 0.62f);
                rt.anchorMax = new Vector2(1.1f, i == 0 ? 0.98f : 1.02f);
                rt.offsetMin = rt.offsetMax = Vector2.zero;
                raw.uvRect = new Rect(i * 0.37f, 0f, i == 0 ? 1.3f : 0.9f, 1f);
                _auroras[i] = raw;
            }
        }

        void BuildLanternGlows(Transform backdrop)
        {
            foreach (var l in Lights)
            {
                var img = IceFx.NewImage(backdrop, UiShapes.Dot, "LanternGlow");
                var rt = img.rectTransform;
                rt.anchorMin = rt.anchorMax = new Vector2(l.x, l.y);
                var s = 170f * l.z;
                rt.sizeDelta = new Vector2(s, s);
                img.color = new Color(1f, 0.72f, 0.32f, 0f);
                _twinklers.Add(new Twinkler
                {
                    G = img, Base = 0.32f, Amp = 0.12f, Speed = Random.Range(5f, 9f), Phase = Random.value * 10f
                });
            }
        }

        static void BuildVignette(RectTransform layer)
        {
            // dark floor so cards and the music player read clearly
            var floor = IceFx.NewImage(layer, UiShapes.FadeUp, "Floor");
            floor.color = new Color(0.01f, 0.03f, 0.09f, 0.62f);
            var f = floor.rectTransform;
            f.anchorMin = Vector2.zero;
            f.anchorMax = new Vector2(1f, 0.42f);
            f.offsetMin = f.offsetMax = Vector2.zero;

            // a softer band from the top
            var top = IceFx.NewImage(layer, UiShapes.FadeUp, "Ceiling");
            top.color = new Color(0.01f, 0.03f, 0.1f, 0.5f);
            var t = top.rectTransform;
            t.anchorMin = new Vector2(0f, 0.8f);
            t.anchorMax = Vector2.one;
            t.offsetMin = t.offsetMax = Vector2.zero;
            t.localScale = new Vector3(1f, -1f, 1f);

            // overall dim so the painting sits back behind the glass cards
            var dim = IceFx.NewImage(layer, null, "Dim");
            dim.color = new Color(0.02f, 0.04f, 0.12f, 0.22f);
            var d = dim.rectTransform;
            d.anchorMin = Vector2.zero;
            d.anchorMax = Vector2.one;
            d.offsetMin = d.offsetMax = Vector2.zero;
        }

        void BuildDrifters(RectTransform layer)
        {
            var spots = new[]
            {
                new Vector2(0.06f, 0.82f), new Vector2(0.94f, 0.74f), new Vector2(0.04f, 0.3f), new Vector2(0.96f, 0.2f)
            };
            foreach (var at in spots)
            {
                var img = IceFx.NewImage(layer, WinterSprites.Snowflake, "DriftFlake");
                var rt = img.rectTransform;
                rt.anchorMin = rt.anchorMax = at;
                var s = Random.Range(70f, 120f);
                rt.sizeDelta = new Vector2(s, s);
                img.color = new Color(0.8f, 0.94f, 1f, Random.Range(0.12f, 0.22f));
                _flakes.Add((rt, at, Random.Range(0.25f, 0.5f), Random.Range(-14f, 14f)));
            }
        }

        void BuildGarland(Vector2 size)
        {
            foreach (var b in _bulbs) Destroy(b.gameObject);
            foreach (var w in _wires) Destroy(w.gameObject);
            _bulbs.Clear();
            _wires.Clear();
            _bulbTwinklers.Clear();

            var swags = size.x > 1400f ? 4 : size.x > 900f ? 3 : 2;
            const int perSwag = 9;
            var sag = Mathf.Clamp(size.y * 0.06f, 40f, 80f);
            var points = new List<Vector2>();
            for (var s = 0; s < swags; s++)
            for (var i = 0; i <= 24; i++)
            {
                if (s > 0 && i == 0) continue;
                var u = i / 24f;
                var x = (s + u) / swags * size.x - size.x * 0.5f;
                var y = size.y * 0.5f - 6f - sag * 4f * u * (1f - u);
                points.Add(new Vector2(x, y));
            }

            for (var i = 0; i < points.Count - 1; i++)
            {
                var a = points[i];
                var b = points[i + 1];
                var wire = IceFx.NewImage(_garland, null, "Wire");
                wire.color = new Color(0.06f, 0.12f, 0.1f, 0.85f);
                var rt = wire.rectTransform;
                rt.anchorMin = rt.anchorMax = new Vector2(0.5f, 0.5f);
                rt.sizeDelta = new Vector2(Vector2.Distance(a, b) + 1f, 3f);
                rt.anchoredPosition = (a + b) * 0.5f;
                rt.localRotation = Quaternion.Euler(0, 0, Mathf.Atan2(b.y - a.y, b.x - a.x) * Mathf.Rad2Deg);
                _wires.Add(rt);
            }

            var bulbIndex = 0;
            for (var s = 0; s < swags; s++)
            for (var i = 1; i < perSwag; i++)
            {
                var u = i / (float)perSwag;
                var x = (s + u) / swags * size.x - size.x * 0.5f;
                var y = size.y * 0.5f - 6f - sag * 4f * u * (1f - u) - 9f;
                var colour = BulbColours[bulbIndex++ % BulbColours.Length];

                var glow = IceFx.NewImage(_garland, UiShapes.Dot, "BulbGlow");
                glow.color = new Color(colour.r, colour.g, colour.b, 0.4f);
                var grt = glow.rectTransform;
                grt.anchorMin = grt.anchorMax = new Vector2(0.5f, 0.5f);
                grt.sizeDelta = new Vector2(54f, 54f);
                grt.anchoredPosition = new Vector2(x, y);
                _bulbs.Add(grt);
                _bulbTwinklers.Add(new Twinkler
                {
                    G = glow, Base = 0.38f, Amp = 0.3f, Speed = Random.Range(1.2f, 3.2f), Phase = Random.value * 10f
                });

                var bulb = IceFx.NewImage(_garland, UiShapes.Dot, "Bulb");
                bulb.color = Color.Lerp(colour, Color.white, 0.35f);
                var brt = bulb.rectTransform;
                brt.anchorMin = brt.anchorMax = new Vector2(0.5f, 0.5f);
                brt.sizeDelta = new Vector2(16f, 20f);
                brt.anchoredPosition = new Vector2(x, y);
                _bulbs.Add(brt);
            }
        }

        // ---------- animate ----------

        void LateUpdate()
        {
            var t = Time.unscaledTime;
            var size = _canvas.rect.size;
            if (_garland != null && (size - _lastSize).sqrMagnitude > 4f && size.x > 0f)
            {
                _lastSize = size;
                BuildGarland(size);
            }

            Twinkle(_twinklers, t);
            Twinkle(_bulbTwinklers, t);

            if (_auroras != null)
            {
                for (var i = 0; i < _auroras.Length; i++)
                {
                    var r = _auroras[i].uvRect;
                    r.x += Time.unscaledDeltaTime * (i == 0 ? 0.006f : -0.004f);
                    _auroras[i].uvRect = r;
                    var c = _auroras[i].color;
                    c.a = (i == 0 ? 0.2f : 0.13f) * (0.7f + 0.3f * Mathf.Sin(t * 0.35f + i * 2f));
                    _auroras[i].color = c;
                }
            }

            foreach (var (rt, at, speed, spin) in _flakes)
            {
                if (rt == null) continue;
                rt.anchoredPosition = new Vector2(Mathf.Sin(t * speed + at.x * 9f) * 14f, Mathf.Cos(t * speed * 0.8f + at.y * 7f) * 10f);
                rt.localRotation = Quaternion.Euler(0, 0, t * spin);
            }
        }

        static void Twinkle(List<Twinkler> list, float t)
        {
            for (var i = 0; i < list.Count; i++)
            {
                var tw = list[i];
                if (tw.G == null) continue;
                var c = tw.G.color;
                var wave = Mathf.Sin(t * tw.Speed + tw.Phase) * 0.6f + Mathf.Sin(t * tw.Speed * 2.3f + tw.Phase) * 0.4f;
                c.a = Mathf.Clamp01(tw.Base + tw.Amp * wave);
                tw.G.color = c;
            }
        }

        static Texture2D AuroraTexture()
        {
            const int w = 256, h = 96;
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false)
            {
                wrapMode = TextureWrapMode.Repeat,
                filterMode = FilterMode.Bilinear,
                hideFlags = HideFlags.HideAndDontSave
            };
            var px = new Color32[w * h];
            for (var x = 0; x < w; x++)
            {
                var u = x / (float)w * Mathf.PI * 2f;
                var centre = h * 0.45f + Mathf.Sin(u * 2f) * 12f + Mathf.Sin(u * 5f + 1.3f) * 5f;
                var rays = 0.55f + 0.45f * Mathf.Pow(Mathf.Abs(Mathf.Sin(u * 11f + Mathf.Sin(u * 3f))), 1.5f);
                for (var y = 0; y < h; y++)
                {
                    var d = (y - centre) / (y > centre ? 26f : 9f);   // long soft curtain upwards, crisp lower edge
                    var a = Mathf.Exp(-d * d) * rays;
                    px[y * w + x] = new Color32(255, 255, 255, (byte)(Mathf.Clamp01(a) * 255f));
                }
            }
            tex.SetPixels32(px);
            tex.Apply(false, true);
            return tex;
        }
    }
}
