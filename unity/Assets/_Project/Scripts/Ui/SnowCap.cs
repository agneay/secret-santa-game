using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// A drift of snow sitting on the top edge of a card. It's a height field drawn as a mesh:
    /// it starts as a thin lumpy layer, slowly settles thicker on its own, and grows wherever
    /// falling flakes land on it (see <see cref="TryLand"/>). Icicles hang from the underside.
    /// Put it as a child of the card, stretched across the top (the builder does this).
    /// </summary>
    [RequireComponent(typeof(CanvasRenderer))]
    public sealed class SnowCap : MaskableGraphic
    {
        public static readonly List<SnowCap> All = new List<SnowCap>();

        [Tooltip("How far the snow tucks down over the card's top edge, in pixels.")]
        public float tuck = 12f;
        [Tooltip("Tallest the drift may grow above the edge.")]
        public float maxHeight = 46f;
        [Tooltip("Height the drift settles towards on its own, without flakes landing.")]
        public float restingHeight = 18f;
        [Tooltip("Pixels per second the drift settles towards the resting height.")]
        public float settleRate = 0.9f;
        public Color topColor = new Color(1f, 1f, 1f, 1f);
        public Color bottomColor = new Color(0.78f, 0.89f, 0.98f, 1f);
        public Color icicleColor = new Color(0.86f, 0.97f, 1f, 0.9f);

        const int Columns = 96;
        readonly float[] _height = new float[Columns];
        readonly float[] _lumps = new float[Columns];
        readonly float[] _under = new float[Columns];
        readonly List<(int col, float len, float width)> _icicles = new List<(int, float, float)>();
        bool _dirty = true;

        protected override void Awake()
        {
            base.Awake();
            raycastTarget = false;
            var seed = Random.value * 100f;
            for (var i = 0; i < Columns; i++)
            {
                var u = i / (float)(Columns - 1);
                _lumps[i] = Mathf.PerlinNoise(seed, u * 7f) * 0.8f + Mathf.PerlinNoise(seed + 3f, u * 19f) * 0.35f;
                _under[i] = Mathf.PerlinNoise(seed + 9f, u * 11f) * 6f;
                _height[i] = 5f + _lumps[i] * 7f;
            }
            for (var k = 0; k < 9; k++)
                _icicles.Add((Random.Range(6, Columns - 6), Random.Range(7f, 20f), Random.Range(2.5f, 4.5f)));
        }

        protected override void OnEnable() { base.OnEnable(); All.Add(this); }
        protected override void OnDisable() { All.Remove(this); base.OnDisable(); }

        void Update()
        {
            // Slow settling, shaped by the lumps so it never looks like a ruler line
            var dt = Time.unscaledDeltaTime;
            for (var i = 0; i < Columns; i++)
            {
                var target = restingHeight * (0.65f + _lumps[i] * 0.55f);
                if (_height[i] < target) { _height[i] = Mathf.Min(target, _height[i] + settleRate * dt); _dirty = true; }
            }
            if (_dirty) { _dirty = false; SetVerticesDirty(); }
        }

        /// <summary>Surface height (local y) at local x, or null if x is outside the drift.</summary>
        float? SurfaceAt(float localX)
        {
            var r = rectTransform.rect;
            var u = Mathf.InverseLerp(r.xMin, r.xMax, localX);
            if (localX < r.xMin || localX > r.xMax) return null;
            var f = u * (Columns - 1);
            var i = Mathf.Min(Columns - 2, Mathf.FloorToInt(f));
            return r.yMin + tuck + Mathf.Lerp(Shaped(i), Shaped(i + 1), f - i);
        }

        /// <summary>
        /// If a flake at this world position has reached the snow surface, pile it on and return true.
        /// </summary>
        public bool TryLand(Vector3 worldPos, float amount)
        {
            if (!isActiveAndEnabled || color.a < 0.5f) return false;
            var local = rectTransform.InverseTransformPoint(worldPos);
            var surface = SurfaceAt(local.x);
            if (surface == null || local.y > surface.Value || local.y < surface.Value - 14f) return false;
            Accumulate(local.x, amount);
            return true;
        }

        public void Accumulate(float localX, float amount)
        {
            var r = rectTransform.rect;
            var centre = Mathf.InverseLerp(r.xMin, r.xMax, localX) * (Columns - 1);
            for (var i = Mathf.Max(0, (int)centre - 5); i <= Mathf.Min(Columns - 1, (int)centre + 5); i++)
            {
                var d = (i - centre) / 2.6f;
                _height[i] = Mathf.Min(maxHeight * (0.8f + _lumps[i] * 0.25f), _height[i] + amount * Mathf.Exp(-d * d));
            }
            Relax();
            _dirty = true;
        }

        /// <summary>Knock the drift off (the burst transition does this). Returns world-space chunk positions.</summary>
        public List<Vector3> ShakeOff()
        {
            var r = rectTransform.rect;
            var chunks = new List<Vector3>();
            for (var i = 2; i < Columns; i += 4)
            {
                var x = Mathf.Lerp(r.xMin, r.xMax, i / (float)(Columns - 1));
                var y = r.yMin + tuck + Shaped(i) * 0.5f;
                if (Shaped(i) > 3f) chunks.Add(rectTransform.TransformPoint(new Vector3(x, y, 0)));
            }
            for (var i = 0; i < Columns; i++) _height[i] = 1.5f + _lumps[i] * 2f;
            _dirty = true;
            return chunks;
        }

        void Relax()
        {
            // Snow slumps: no column stands much taller than its neighbours
            for (var pass = 0; pass < 2; pass++)
            for (var i = 1; i < Columns - 1; i++)
            {
                var avg = (_height[i - 1] + _height[i + 1]) * 0.5f;
                if (_height[i] > avg + 4f) _height[i] = Mathf.Lerp(_height[i], avg + 4f, 0.5f);
            }
        }

        /// <summary>Height with the ends rounded off so the drift wraps the card's corners.</summary>
        float Shaped(int i)
        {
            var u = i / (float)(Columns - 1);
            var edge = Mathf.Clamp01(Mathf.Min(u, 1f - u) / 0.06f);
            edge = Mathf.Sqrt(edge);
            return _height[i] * edge;
        }

        protected override void OnPopulateMesh(VertexHelper vh)
        {
            vh.Clear();
            var r = rectTransform.rect;
            var baseY = r.yMin + tuck;
            var shadow = new Color(0.02f, 0.06f, 0.14f, 0.28f);
            var clearShadow = new Color(shadow.r, shadow.g, shadow.b, 0f);
            var top = topColor * color;
            var bottom = bottomColor * color;
            var feather = new Color(top.r, top.g, top.b, 0f);

            for (var i = 0; i < Columns; i++)
            {
                var u = i / (float)(Columns - 1);
                var x = Mathf.Lerp(r.xMin, r.xMax, u);
                var edge = Mathf.Clamp01(Mathf.Min(u, 1f - u) / 0.06f);
                var h = Shaped(i);
                var under = Mathf.Lerp(baseY - 2f, r.yMin + _under[i] * 0.4f, edge);
                var surface = baseY + h;
                var midColor = Color.Lerp(bottom, top, 0.65f);

                vh.AddVert(new Vector3(x, under - 9f), clearShadow, Vector2.zero);       // 0 shadow fade
                vh.AddVert(new Vector3(x, under), shadow * color.a, Vector2.zero);       // 1 shadow edge
                vh.AddVert(new Vector3(x, under), bottom, Vector2.zero);                 // 2 snow underside
                vh.AddVert(new Vector3(x, surface - 4f), midColor, Vector2.zero);        // 3 just below crest
                vh.AddVert(new Vector3(x, surface), top, Vector2.zero);                  // 4 crest
                vh.AddVert(new Vector3(x, surface + 1.6f), feather, Vector2.zero);       // 5 soft edge

                if (i == 0) continue;
                var a = (i - 1) * 6; var b = i * 6;
                Quad(vh, a + 0, a + 1, b + 1, b + 0);
                Quad(vh, a + 2, a + 3, b + 3, b + 2);
                Quad(vh, a + 3, a + 4, b + 4, b + 3);
                Quad(vh, a + 4, a + 5, b + 5, b + 4);
            }

            // Icicles hanging from the underside; they lengthen a little as the drift thickens
            var tip = new Color(icicleColor.r, icicleColor.g, icicleColor.b, 0.15f) * color;
            var root = icicleColor * color;
            foreach (var (col, len, width) in _icicles)
            {
                var u = col / (float)(Columns - 1);
                var x = Mathf.Lerp(r.xMin, r.xMax, u);
                var y = r.yMin + _under[col] * 0.4f + 1f;
                var l = len * Mathf.Lerp(0.35f, 1f, Mathf.Clamp01(_height[col] / maxHeight * 1.6f));
                var start = vh.currentVertCount;
                vh.AddVert(new Vector3(x - width, y), root, Vector2.zero);
                vh.AddVert(new Vector3(x + width, y), root, Vector2.zero);
                vh.AddVert(new Vector3(x + width * 0.15f, y - l), tip, Vector2.zero);
                vh.AddTriangle(start, start + 1, start + 2);
            }
        }

        static void Quad(VertexHelper vh, int a, int b, int c, int d)
        {
            vh.AddTriangle(a, b, c);
            vh.AddTriangle(c, d, a);
        }
    }
}
