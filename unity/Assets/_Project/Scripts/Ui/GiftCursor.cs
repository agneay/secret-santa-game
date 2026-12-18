using UnityEngine;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Replaces the mouse pointer with a little wrapped gift. Over a button the lid pops up and
    /// sparkles appear (buttons call <see cref="SetHover"/>). Textures are drawn in code at 32 px,
    /// a size every browser and OS accepts for custom cursors. Put it on any object in each scene.
    /// </summary>
    public sealed class GiftCursor : MonoBehaviour
    {
        const int Size = 32;
        static readonly Vector2 Hotspot = new Vector2(16f, 18f);

        static Texture2D _closed, _open;
        static bool _hover;

        void OnEnable() => Apply();

        public static void SetHover(bool hover)
        {
            if (_hover == hover) return;
            _hover = hover;
            Apply();
        }

        static void Apply()
        {
            if (Application.isMobilePlatform) return;
            if (_closed == null) _closed = Draw(false);
            if (_open == null) _open = Draw(true);
            Cursor.SetCursor(_hover ? _open : _closed, Hotspot, CursorMode.Auto);
        }

        void OnDestroy()
        {
            // the next scene's GiftCursor sets it again; reset hover so it doesn't stick
            _hover = false;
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
