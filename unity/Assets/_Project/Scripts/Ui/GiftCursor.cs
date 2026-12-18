using UnityEngine;

namespace SecretSanta.Ui
{
    /// <summary>
    /// The festive mouse pointer. The style comes from the Account panel (<see cref="UserPrefs.Cursor"/>):
    /// a wrapped gift whose lid pops open over buttons (buttons call <see cref="SetHover"/>), a candy
    /// cane, a snowflake, or the normal system pointer. Textures are drawn in code at 32 px, a size
    /// every browser and OS accepts for custom cursors. Put it on any object in each scene.
    /// </summary>
    public sealed class GiftCursor : MonoBehaviour
    {
        const int Size = 32;
        static readonly Vector2 GiftHotspot = new Vector2(16f, 18f);
        static readonly Vector2 CaneHotspot = new Vector2(6f, 4f);   // the hook's tip, top-left
        static readonly Vector2 FlakeHotspot = new Vector2(16f, 16f);

        static Texture2D _closed, _open, _cane, _flake;
        static bool _hover;

        void OnEnable()
        {
            UserPrefs.Changed += Apply;
            Apply();
        }

        void OnDisable() => UserPrefs.Changed -= Apply;

        public static void SetHover(bool hover)
        {
            if (_hover == hover) return;
            _hover = hover;
            Apply();
        }

        static void Apply()
        {
            if (Application.isMobilePlatform) return;
            switch (UserPrefs.Cursor)
            {
                case CursorStyle.Normal:
                    Cursor.SetCursor(null, Vector2.zero, CursorMode.Auto);
                    break;
                case CursorStyle.CandyCane:
                    if (_cane == null) _cane = DrawCane();
                    Cursor.SetCursor(_cane, CaneHotspot, CursorMode.Auto);
                    break;
                case CursorStyle.Snowflake:
                    if (_flake == null) _flake = DrawFlake(false);
                    Cursor.SetCursor(_hover ? DrawFlakeHover() : _flake, FlakeHotspot, CursorMode.Auto);
                    break;
                default:
                    if (_closed == null) _closed = Draw(false);
                    if (_open == null) _open = Draw(true);
                    Cursor.SetCursor(_hover ? _open : _closed, GiftHotspot, CursorMode.Auto);
                    break;
            }
        }

        void OnDestroy()
        {
            // the next scene's GiftCursor sets it again; reset hover so it doesn't stick
            _hover = false;
        }

        /// <summary>The picture for a cursor style, for the Account panel's options (null for Normal).</summary>
        public static Texture2D Preview(CursorStyle style) => style switch
        {
            CursorStyle.Gift => _closed != null ? _closed : _closed = Draw(false),
            CursorStyle.CandyCane => _cane != null ? _cane : _cane = DrawCane(),
            CursorStyle.Snowflake => _flake != null ? _flake : _flake = DrawFlake(false),
            _ => null
        };

        static Texture2D _flakeHover;
        static Texture2D DrawFlakeHover() => _flakeHover != null ? _flakeHover : _flakeHover = DrawFlake(true);

        /// <summary>A red-and-white candy cane, hook at the top left (where it points).</summary>
        static Texture2D DrawCane()
        {
            var red = new Color32(220, 36, 52, 255);
            var white = new Color32(250, 250, 255, 255);
            var outline = new Color32(60, 10, 20, 255);
            var px = Clear();
            // image space: x right, y down (flipped when written)
            bool Stick(float x, float y)
            {
                // straight part: from (11,9) down-right to (26,29), 4 px thick
                var ax = 11f; var ay = 9f; var bx = 26f; var by = 29f;
                var t = Mathf.Clamp01(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) * (bx - ax) + (by - ay) * (by - ay)));
                var dx = x - (ax + t * (bx - ax)); var dy = y - (ay + t * (by - ay));
                return dx * dx + dy * dy <= 5.2f;
            }
            bool Hook(float x, float y)
            {
                // arc centred at (7.5,9) radius 4.5, upper half, plus its tail at (3,9..12)
                var dx = x - 7.5f; var dy = y - 9f;
                var d = Mathf.Sqrt(dx * dx + dy * dy);
                if (Mathf.Abs(d - 4.5f) <= 2.1f && y <= 9.5f) return true;
                return x >= 1.4f && x <= 5.2f && y >= 9f && y <= 12.5f;
            }
            bool Solid(int x, int y) => x >= 0 && y >= 0 && x < Size && y < Size && (Stick(x + 0.5f, y + 0.5f) || Hook(x + 0.5f, y + 0.5f));
            for (var y = 0; y < Size; y++)
            for (var x = 0; x < Size; x++)
            {
                Color32 c;
                if (Solid(x, y))
                    c = ((x + y) / 3) % 2 == 0 ? red : white; // diagonal stripes
                else if (Solid(x - 1, y) || Solid(x + 1, y) || Solid(x, y - 1) || Solid(x, y + 1))
                    c = outline;
                else continue;
                px[(Size - 1 - y) * Size + x] = c;
            }
            return Bake(px);
        }

        /// <summary>A six-armed ice-blue snowflake; brighter with a glow while over a button.</summary>
        static Texture2D DrawFlake(bool bright)
        {
            var core = bright ? new Color32(255, 255, 255, 255) : new Color32(215, 240, 255, 255);
            var outline = new Color32(30, 70, 120, 255);
            var px = Clear();
            bool Arm(float x, float y)
            {
                var dx = x - 15.5f; var dy = y - 15.5f;
                var r = Mathf.Sqrt(dx * dx + dy * dy);
                if (r > 13.5f) return false;
                if (r < 2.4f) return true;
                var a = Mathf.Atan2(dy, dx);
                var seg = Mathf.PI / 3f;
                var local = Mathf.Repeat(a + seg * 0.5f, seg) - seg * 0.5f; // angle from the nearest arm
                var across = Mathf.Abs(Mathf.Sin(local) * r);
                if (across <= 1.0f) return true;
                // little V branches two thirds out
                var along = Mathf.Cos(local) * r;
                return along > 6.5f && along < 11.5f && Mathf.Abs(across - (along - 6.5f) * 0.9f) <= 0.9f && across < 4.2f;
            }
            bool Solid(int x, int y) => x >= 0 && y >= 0 && x < Size && y < Size && Arm(x + 0.5f, y + 0.5f);
            for (var y = 0; y < Size; y++)
            for (var x = 0; x < Size; x++)
            {
                Color32 c;
                if (Solid(x, y)) c = core;
                else if (Solid(x - 1, y) || Solid(x + 1, y) || Solid(x, y - 1) || Solid(x, y + 1)) c = outline;
                else if (bright)
                {
                    var dx = x - 15.5f; var dy = y - 15.5f;
                    var g = Mathf.Clamp01(1f - Mathf.Sqrt(dx * dx + dy * dy) / 16f);
                    if (g <= 0f) continue;
                    c = new Color32(180, 225, 255, (byte)(g * g * 120));
                }
                else continue;
                px[y * Size + x] = c;
            }
            return Bake(px);
        }

        static Color32[] Clear() => new Color32[Size * Size];

        static Texture2D Bake(Color32[] px)
        {
            var tex = new Texture2D(Size, Size, TextureFormat.RGBA32, false)
            {
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp,
                hideFlags = HideFlags.HideAndDontSave
            };
            tex.SetPixels32(px);
            tex.Apply(false, false); // stays readable: Cursor.SetCursor needs that
            return tex;
        }

        static Texture2D Draw(bool open)
        {
            var box = new Color32(214, 40, 56, 255);
            var boxShade = new Color32(170, 24, 44, 255);
            var lid = new Color32(236, 62, 74, 255);
            var ribbon = new Color32(255, 210, 80, 255);
            var ribbonShade = new Color32(220, 160, 40, 255);
            var outline = new Color32(40, 8, 16, 255);
            var spark = new Color32(255, 250, 220, 255);
            var clear = new Color32(0, 0, 0, 0);

            var lift = open ? 4 : 0;
            var px = new Color32[Size * Size];
            for (var i = 0; i < px.Length; i++) px[i] = clear;

            bool Box(int x, int y) => x >= 5 && x <= 26 && y >= 2 && y <= 17;
            bool Lid(int x, int y) => x >= 3 && x <= 28 && y >= 18 + lift && y <= 22 + lift;
            bool Loop(int x, int y, int cx)
            {
                var dx = x - cx;
                var dy = y - (26 + lift);
                var d2 = dx * dx + dy * dy;
                return d2 <= 12 && d2 >= 3;
            }
            bool Bow(int x, int y) => Loop(x, y, 12) || Loop(x, y, 19) || (x >= 15 && x <= 16 && y >= 23 + lift && y <= 25 + lift);

            Color32 Fill(int x, int y)
            {
                if (Bow(x, y)) return ribbon;
                if (Lid(x, y)) return x >= 14 && x <= 17 ? ribbon : lid;
                if (Box(x, y))
                {
                    if (x >= 14 && x <= 17) return x == 17 ? ribbonShade : ribbon;
                    return x >= 23 || y <= 4 ? boxShade : box;
                }
                return clear;
            }

            bool Solid(int x, int y) => x >= 0 && y >= 0 && x < Size && y < Size && Fill(x, y).a > 0;

            for (var y = 0; y < Size; y++)
            for (var x = 0; x < Size; x++)
            {
                var c = Fill(x, y);
                if (c.a == 0 && (Solid(x - 1, y) || Solid(x + 1, y) || Solid(x, y - 1) || Solid(x, y + 1)))
                    c = outline;
                px[y * Size + x] = c;
            }

            if (open)
            {
                // a few sparkles escaping from the gift
                foreach (var (x, y) in new[] { (7, 25), (24, 27), (27, 23), (4, 21), (21, 30) })
                {
                    px[y * Size + x] = spark;
                    if (x + 1 < Size) px[y * Size + x + 1] = new Color32(255, 230, 140, 200);
                    if (y + 1 < Size) px[(y + 1) * Size + x] = new Color32(255, 230, 140, 200);
                }
            }

            var tex = new Texture2D(Size, Size, TextureFormat.RGBA32, false)
            {
                filterMode = FilterMode.Point,
                wrapMode = TextureWrapMode.Clamp,
                hideFlags = HideFlags.HideAndDontSave
            };
            tex.SetPixels32(px);
            tex.Apply(false, false); // stays readable: Cursor.SetCursor needs that
            return tex;
        }
    }
}
