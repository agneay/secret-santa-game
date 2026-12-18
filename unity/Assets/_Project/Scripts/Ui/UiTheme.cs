using System.Collections.Generic;
using UnityEngine;

namespace SecretSanta.Ui
{
    /// <summary>The colour palette shared by every screen: night sky, ice glass, gold and berry red.</summary>
    public static class UiPalette
    {
        public static readonly Color Night = new Color(0.02f, 0.05f, 0.12f);
        public static readonly Color Ink = new Color(0.04f, 0.09f, 0.18f);           // dark text on gold
        public static readonly Color Snow = new Color(0.95f, 0.98f, 1f);
        public static readonly Color Frost = new Color(0.74f, 0.88f, 0.98f);         // secondary text
        public static readonly Color Ice = new Color(0.55f, 0.85f, 1f);
        public static readonly Color GoldTop = new Color(1f, 0.88f, 0.5f);
        public static readonly Color GoldBottom = new Color(0.98f, 0.62f, 0.2f);
        public static readonly Color BerryTop = new Color(0.93f, 0.3f, 0.36f);
        public static readonly Color BerryBottom = new Color(0.66f, 0.09f, 0.2f);
        public static readonly Color PineTop = new Color(0.2f, 0.72f, 0.56f);
        public static readonly Color PineBottom = new Color(0.06f, 0.42f, 0.36f);
        public static readonly Color IceTop = new Color(0.4f, 0.74f, 1f);
        public static readonly Color IceBottom = new Color(0.16f, 0.42f, 0.86f);
        public static readonly Color GlassFill = new Color(0.06f, 0.14f, 0.27f, 0.62f);
        public static readonly Color GlassEdge = new Color(0.78f, 0.93f, 1f, 0.34f);
        public static readonly Color FieldFill = new Color(0.01f, 0.05f, 0.12f, 0.58f);
        public static readonly Color FieldEdge = new Color(0.7f, 0.88f, 1f, 0.28f);
        public static readonly Color FieldFocus = new Color(0.55f, 0.88f, 1f, 0.95f);
    }

    /// <summary>
    /// The game's fonts (SIL Open Font License, see unity/Licenses). Loaded from
    /// Resources/Fonts so runtime-built UI (music player, toasts) matches the scenes.
    /// Falls back to Unity's built-in font if a file is missing.
    /// </summary>
    public static class UiFonts
    {
        public const string BodyPath = "Fonts/Nunito-SemiBold";
        public const string BoldPath = "Fonts/Nunito-ExtraBold";
        public const string ItalicPath = "Fonts/Nunito-SemiBoldItalic";
        public const string DisplayPath = "Fonts/Fredoka-SemiBold";
        public const string TitlePath = "Fonts/MountainsOfChristmas-Bold";

        static readonly Dictionary<string, Font> Cache = new Dictionary<string, Font>();

        public static Font Body => Load(BodyPath);
        public static Font Bold => Load(BoldPath);
        public static Font Italic => Load(ItalicPath);
        public static Font Display => Load(DisplayPath);
        public static Font Title => Load(TitlePath);

        static Font Load(string path)
        {
            if (Cache.TryGetValue(path, out var f) && f != null) return f;
            f = Resources.Load<Font>(path);
            if (f == null) f = Resources.GetBuiltinResource<Font>("LegacyRuntime.ttf");
            Cache[path] = f;
            return f;
        }

        /// <summary>The font file that stands for a style, so text never uses fake bold or italic.</summary>
        public static Font For(FontStyle style) => style switch
        {
            FontStyle.Bold => Bold,
            FontStyle.BoldAndItalic => Bold,
            FontStyle.Italic => Italic,
            _ => Body
        };
    }

    /// <summary>
    /// Procedural sprites for the modern look: anti-aliased rounded rectangles (9-sliced, so one
    /// texture serves every size), a feathered glow and a vertical fade. Generated once, no imports.
    /// </summary>
    public static class UiShapes
    {
        /// <summary>Corner radius baked into <see cref="Rounded"/> and <see cref="RoundedRing"/>, in texture pixels.</summary>
        public const float BakedRadius = 32f;

        static Sprite _rounded, _ring, _glow, _fadeDown, _dot;

        /// <summary>Solid rounded rectangle. Set Image.pixelsPerUnitMultiplier = BakedRadius / radius.</summary>
        public static Sprite Rounded => _rounded ? _rounded : _rounded = RoundedRect(128, BakedRadius, 0f);

        /// <summary>A 2.5 px rounded outline, same geometry as <see cref="Rounded"/>.</summary>
        public static Sprite RoundedRing => _ring ? _ring : _ring = RoundedRect(128, BakedRadius, 2.5f);

        /// <summary>Very soft rounded blob for shadows and hover glows (9-sliced).</summary>
        /// <summary>Feather width of <see cref="Glow"/>, in texture pixels: the glow is fully clear this far out.</summary>
        public const float GlowFeather = 44f;

        /// <summary>
        /// Very soft halo for hover glows (9-sliced): solid inside a rounded rectangle inset by
        /// <see cref="GlowFeather"/>, fading smoothly to fully transparent at the texture's edge,
        /// so no box outline ever shows.
        /// </summary>
        public static Sprite Glow => _glow ? _glow : _glow = Make(128, 128, 62, (x, y) =>
        {
            const float inner = 18f;                                   // corner radius of the solid core
            var px = Mathf.Abs(x + 0.5f - 64f) - (64f - GlowFeather - inner);
            var py = Mathf.Abs(y + 0.5f - 64f) - (64f - GlowFeather - inner);
            var outside = Mathf.Sqrt(Mathf.Max(px, 0f) * Mathf.Max(px, 0f) + Mathf.Max(py, 0f) * Mathf.Max(py, 0f))
                          + Mathf.Min(Mathf.Max(px, py), 0f) - inner;  // signed distance to the core
            var t = Mathf.Clamp01(outside / GlowFeather);
            var a = 1f - t;
            return a * a * a * (a * (a * 6f - 15f) + 10f);              // smootherstep: reaches 0 with zero slope
        });

        /// <summary>Vertical fade: opaque at the bottom, clear at the top (for vignettes and floors).</summary>
        public static Sprite FadeUp => _fadeDown ? _fadeDown : _fadeDown = Make(4, 128, 0, (x, y) =>
        {
            var t = 1f - y / 127f;
            return t * t;
        });

        /// <summary>Round soft dot for stars, sparkles and fairy lights.</summary>
        public static Sprite Dot => _dot ? _dot : _dot = Make(64, 64, 0, (x, y) =>
        {
            var dx = (x - 31.5f) / 31.5f;
            var dy = (y - 31.5f) / 31.5f;
            var d = Mathf.Sqrt(dx * dx + dy * dy);
            var core = Mathf.Clamp01((0.45f - d) / 0.1f);
            var halo = Mathf.Clamp01(1f - d);
            return Mathf.Max(core, halo * halo * 0.55f);
        });

        static Sprite RoundedRect(int size, float radius, float ring)
        {
            return Make(size, size, Mathf.CeilToInt(radius) + 2, (x, y) =>
            {
                var d = RoundedDistance(x, y, size, size, radius);
                var fill = Mathf.Clamp01(0.5f - d);                 // 1 px anti-aliased edge
                if (ring <= 0f) return fill;
                var inner = Mathf.Clamp01(0.5f - (d + ring));
                return Mathf.Clamp01(fill - inner);
            });
        }

        /// <summary>Signed distance (pixels) from a pixel centre to a rounded rectangle filling the texture.</summary>
        static float RoundedDistance(int x, int y, int w, int h, float r)
        {
            var px = x + 0.5f - w * 0.5f;
            var py = y + 0.5f - h * 0.5f;
            var qx = Mathf.Abs(px) - (w * 0.5f - r - 1f);
            var qy = Mathf.Abs(py) - (h * 0.5f - r - 1f);
            var ox = Mathf.Max(qx, 0f);
            var oy = Mathf.Max(qy, 0f);
            return Mathf.Sqrt(ox * ox + oy * oy) + Mathf.Min(Mathf.Max(qx, qy), 0f) - r;
        }

        static Sprite Make(int w, int h, int border, System.Func<int, int, float> alpha)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false)
            {
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                hideFlags = HideFlags.HideAndDontSave
            };
            var px = new Color32[w * h];
            for (var y = 0; y < h; y++)
            for (var x = 0; x < w; x++)
                px[y * w + x] = new Color32(255, 255, 255, (byte)Mathf.RoundToInt(Mathf.Clamp01(alpha(x, y)) * 255f));
            tex.SetPixels32(px);
            tex.Apply(false, true);
            var b = Mathf.Min(border, Mathf.Min(w, h) / 2 - 1);
            var sprite = Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(0.5f, 0.5f), 100f, 0,
                SpriteMeshType.FullRect, new Vector4(b, b, b, b));
            sprite.hideFlags = HideFlags.HideAndDontSave;
            return sprite;
        }
    }
}
