using UnityEngine;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Sprites for the winter effects, generated once at runtime. Nothing to import, and no
    /// font glyphs (WebGL has no system-font fallback, so ❄ / ✦ would render as blanks).
    /// </summary>
    public static class WinterSprites
    {
        static Sprite _softDot, _snowflake, _ring, _glassPanel, _softPanel, _sheen, _edgeFrost, _cracks, _streak;
        static Sprite _vinylDisc, _tonearm, _playIcon, _pauseIcon;
        static Sprite[] _shards;

        /// <summary>Round, soft-edged snow particle.</summary>
        public static Sprite SoftDot => _softDot ? _softDot : _softDot = Make(32, 32, (x, y) =>
        {
            var d = Vector2.Distance(new Vector2(x, y), new Vector2(15.5f, 15.5f)) / 15.5f;
            var a = Mathf.Clamp01(1f - d);
            return new Color(1, 1, 1, a * a * (3f - 2f * a));
        });

        /// <summary>Six-armed crystal with side branches.</summary>
        public static Sprite Snowflake => _snowflake ? _snowflake : _snowflake = BuildSnowflake();

        /// <summary>Thin ring for the burst shockwave.</summary>
        public static Sprite Ring => _ring ? _ring : _ring = Make(128, 128, (x, y) =>
        {
            var d = Vector2.Distance(new Vector2(x, y), new Vector2(63.5f, 63.5f));
            var a = Mathf.Exp(-Mathf.Pow((d - 56f) / 3.2f, 2f)) + 0.35f * Mathf.Exp(-Mathf.Pow((d - 50f) / 7f, 2f));
            return new Color(1, 1, 1, Mathf.Clamp01(a));
        });

        /// <summary>
        /// 9-sliced rounded glass pane: a nearly clear centre, an inner glow and a bright rim.
        /// Tint it with an opaque colour; the transparency is baked in.
        /// </summary>
        public static Sprite GlassPanel => _glassPanel ? _glassPanel : _glassPanel = Make(64, 64, (x, y) =>
        {
            var d = RoundedRectDistance(x + .5f, y + .5f, 64, 64, 22f); // >0 inside
            if (d <= 0f) return Color.clear;
            var aa = Mathf.Clamp01(d);
            var rim = Mathf.Exp(-Mathf.Pow((d - 1.6f) / 1.1f, 2f)) * 0.75f;
            var glow = Mathf.Exp(-d / 7f) * 0.22f;
            var top = y > 40 ? 0.08f : 0f; // slightly brighter upper rim
            return new Color(1, 1, 1, aa * Mathf.Clamp01(0.14f + glow + rim + top * Mathf.Exp(-d / 4f)));
        }, new Vector4(26, 26, 26, 26));

        /// <summary>Feathered rounded rect used as the card's shadow / backplate.</summary>
        public static Sprite SoftPanel => _softPanel ? _softPanel : _softPanel = Make(96, 96, (x, y) =>
        {
            var d = RoundedRectDistance(x + .5f, y + .5f, 96, 96, 40f);
            var a = Mathf.Clamp01(d / 22f);
            return new Color(1, 1, 1, a * a * (3f - 2f * a));
        }, new Vector4(44, 44, 44, 44));

        /// <summary>Vertical highlight, bright at the top and gone by the middle.</summary>
        public static Sprite Sheen => _sheen ? _sheen : _sheen = Make(4, 128, (x, y) =>
        {
            var v = y / 127f; // 1 = top
            var a = Mathf.Pow(Mathf.Clamp01((v - 0.45f) / 0.55f), 2.2f) * 0.9f + Mathf.Exp(-Mathf.Pow((v - 0.08f) / 0.06f, 2f)) * 0.12f;
            return new Color(1, 1, 1, a);
        });

        /// <summary>Crystalline frost that hugs the edges and corners.</summary>
        public static Sprite EdgeFrost => _edgeFrost ? _edgeFrost : _edgeFrost = Make(256, 256, (x, y) =>
        {
            float u = x / 255f, v = y / 255f;
            var edge = Mathf.Min(Mathf.Min(u, 1f - u), Mathf.Min(v, 1f - v));
            var corner = Mathf.Min(Vector2.Distance(new Vector2(u, v), new Vector2(Mathf.Round(u), Mathf.Round(v))), 1f);
            var reach = Mathf.Clamp01(1f - edge / 0.16f) * 0.75f + Mathf.Clamp01(1f - corner / 0.32f) * 0.6f;
            var n = Fbm(u * 9f, v * 9f);
            var needles = Mathf.Abs(Mathf.Sin((u * 37f + v * 23f) + n * 6f)) * Mathf.Abs(Mathf.Sin((u * 19f - v * 41f) + n * 5f));
            var a = Mathf.Clamp01(reach * (n * 1.25f - 0.25f) + reach * needles * 0.35f);
            return new Color(1, 1, 1, a);
        });

        /// <summary>Jagged radial cracks for the moment before the card shatters.</summary>
        public static Sprite Cracks => _cracks ? _cracks : _cracks = BuildCracks();

        /// <summary>Soft vertical bar used for the travelling glint.</summary>
        public static Sprite Streak => _streak ? _streak : _streak = Make(64, 4, (x, y) =>
        {
            var d = (x - 31.5f) / 31.5f;
            return new Color(1, 1, 1, Mathf.Exp(-d * d * 5f));
        });

        /// <summary>A few irregular ice shards.</summary>
        public static Sprite[] Shards
        {
            get
            {
                if (_shards != null && _shards.Length > 0 && _shards[0]) return _shards;
                var rng = new System.Random(1225);
                _shards = new Sprite[5];
                for (var i = 0; i < _shards.Length; i++) _shards[i] = BuildShard(rng);
                return _shards;
            }
        }

        /// <summary>Gramophone vinyl disc with grooves, highlight arc, and festive label.</summary>
        public static Sprite VinylDisc => _vinylDisc ? _vinylDisc : _vinylDisc = BuildVinylDisc();

        /// <summary>Brass gramophone tonearm (pivots from top-right).</summary>
        public static Sprite Tonearm => _tonearm ? _tonearm : _tonearm = BuildTonearm();

        /// <summary>Crisp play triangle icon.</summary>
        public static Sprite PlayIcon => _playIcon ? _playIcon : _playIcon = Make(48, 48, (x, y) =>
        {
            var p = new Vector2(x + .5f, y + .5f);
            var a = new Vector2(15f, 10f);
            var b = new Vector2(15f, 38f);
            var c = new Vector2(37f, 24f);
            var d = Mathf.Min(SegmentDistance(p, a, b), Mathf.Min(SegmentDistance(p, b, c), SegmentDistance(p, c, a)));
            return InTriangle(p, a, b, c) ? Color.white : new Color(1, 1, 1, Mathf.Clamp01(1.2f - d));
        });

        /// <summary>Crisp pause bars icon.</summary>
        public static Sprite PauseIcon => _pauseIcon ? _pauseIcon : _pauseIcon = Make(48, 48, (x, y) =>
        {
            var inY = y >= 11 && y <= 36;
            var left = x >= 13 && x <= 20;
            var right = x >= 27 && x <= 34;
            return (inY && (left || right)) ? Color.white : Color.clear;
        });

        // ---------- builders ----------

        static Sprite BuildSnowflake()
        {
            const int s = 64;
            var c = new Vector2(31.5f, 31.5f);
            var segs = new System.Collections.Generic.List<(Vector2 a, Vector2 b, float w)>();
            for (var k = 0; k < 6; k++)
            {
                var ang = k * Mathf.PI / 3f + Mathf.PI / 2f;
                var dir = new Vector2(Mathf.Cos(ang), Mathf.Sin(ang));
                segs.Add((c, c + dir * 28f, 2.1f));
                foreach (var (at, len) in new[] { (0.45f, 9f), (0.72f, 6f) })
                {
                    var p = c + dir * 28f * at;
                    for (var side = -1; side <= 1; side += 2)
                    {
                        var ba = ang + side * Mathf.PI / 3.6f;
                        segs.Add((p, p + new Vector2(Mathf.Cos(ba), Mathf.Sin(ba)) * len, 1.5f));
                    }
                }
            }
            return Make(s, s, (x, y) =>
            {
                var p = new Vector2(x, y);
                var a = 0f;
                foreach (var (sa, sb, w) in segs)
                    a = Mathf.Max(a, Mathf.Clamp01(w - SegmentDistance(p, sa, sb) + 0.5f));
                a = Mathf.Max(a, Mathf.Clamp01(4.5f - Vector2.Distance(p, c)));
                return new Color(1, 1, 1, a);
            });
        }

        static Sprite BuildShard(System.Random rng)
        {
            const int s = 64;
            float R() => (float)rng.NextDouble();
            var pts = new Vector2[3];
            var start = R() * Mathf.PI * 2f;
            for (var i = 0; i < 3; i++)
            {
                var ang = start + i * Mathf.PI * 2f / 3f + (R() - .5f) * 1.1f;
                var rad = (i == 0 ? 30f : 14f + R() * 14f);
                pts[i] = new Vector2(31.5f, 31.5f) + new Vector2(Mathf.Cos(ang), Mathf.Sin(ang)) * rad;
            }
            return Make(s, s, (x, y) =>
            {
                var p = new Vector2(x + .5f, y + .5f);
                var d = Mathf.Min(SegmentDistance(p, pts[0], pts[1]), Mathf.Min(SegmentDistance(p, pts[1], pts[2]), SegmentDistance(p, pts[2], pts[0])));
                if (!InTriangle(p, pts[0], pts[1], pts[2])) return new Color(1, 1, 1, Mathf.Clamp01(1f - d) * 0.9f);
                var face = 0.35f + 0.3f * Mathf.Clamp01((p.x + p.y) / 128f);
                return new Color(1, 1, 1, Mathf.Clamp01(face + Mathf.Exp(-d / 1.6f) * 0.6f));
            });
        }

        static Sprite BuildCracks()
        {
            const int s = 256;
            var alpha = new float[s * s];
            var rng = new System.Random(77);
            float R() => (float)rng.NextDouble();

            void Stamp(Vector2 p, float w, float a)
            {
                int x0 = Mathf.FloorToInt(p.x - w - 1), x1 = Mathf.CeilToInt(p.x + w + 1);
                int y0 = Mathf.FloorToInt(p.y - w - 1), y1 = Mathf.CeilToInt(p.y + w + 1);
                for (var y = Mathf.Max(0, y0); y <= Mathf.Min(s - 1, y1); y++)
                for (var x = Mathf.Max(0, x0); x <= Mathf.Min(s - 1, x1); x++)
                {
                    var v = Mathf.Clamp01(w - Vector2.Distance(new Vector2(x, y), p) + 0.6f) * a;
                    if (v > alpha[y * s + x]) alpha[y * s + x] = v;
                }
            }

            void Crack(Vector2 from, float ang, float length, float width, int depth)
            {
                var p = from;
                var step = 3f;
                for (var t = 0f; t < length; t += step)
                {
                    ang += (R() - .5f) * 0.5f;
                    p += new Vector2(Mathf.Cos(ang), Mathf.Sin(ang)) * step;
                    var w = Mathf.Lerp(width, 0.5f, t / length);
                    Stamp(p, w, 1f);
                    if (depth < 2 && R() < 0.035f)
                        Crack(p, ang + (R() < .5f ? -1 : 1) * (0.5f + R() * 0.6f), (length - t) * 0.55f, w * 0.8f, depth + 1);
                }
            }

            var centre = new Vector2(s * 0.5f, s * 0.52f);
            for (var i = 0; i < 11; i++)
                Crack(centre, i * Mathf.PI * 2f / 11f + R() * 0.4f, 110f + R() * 40f, 1.8f, 0);
            Stamp(centre, 6f, 1f);

            return Make(s, s, (x, y) => new Color(1, 1, 1, alpha[y * s + x]));
        }

        static Sprite BuildVinylDisc()
        {
            const int s = 256;
            var c = new Vector2(127.5f, 127.5f);
            return Make(s, s, (x, y) =>
            {
                var p = new Vector2(x + .5f, y + .5f) - c;
                var r = p.magnitude;
                if (r > 125f || r < 5.5f)
                {
                    var holeAa = r < 5.5f ? Mathf.Clamp01(r - 4.2f) : 0f;
                    if (r < 5.5f && r > 4.2f) return new Color(0.85f, 0.7f, 0.35f, holeAa);
                    return Color.clear;
                }
                var outerAa = Mathf.Clamp01(125f - r);
                // Center festive label (crimson & gold)
                if (r < 42f)
                {
                    var ring = Mathf.Exp(-Mathf.Pow((r - 39.5f) / 1.4f, 2f));
                    var innerRing = Mathf.Exp(-Mathf.Pow((r - 10f) / 1.5f, 2f));
                    var col = Color.Lerp(new Color(0.62f, 0.1f, 0.14f, 1f), new Color(0.95f, 0.78f, 0.34f, 1f), Mathf.Clamp01(ring + innerRing));
                    return col;
                }
                // Grooves + specular sheen
                var grooves = 0.5f + 0.5f * Mathf.Sin(r * 1.65f);
                var ang = Mathf.Atan2(p.y, p.x);
                var sheen = Mathf.Pow(Mathf.Abs(Mathf.Cos(ang - 0.65f)), 7f) * 0.28f;
                var rim = Mathf.Exp(-Mathf.Pow((r - 122.5f) / 1.6f, 2f)) * 0.32f;
                var baseVal = 0.09f + grooves * 0.045f + sheen + rim;
                return new Color(baseVal * 0.92f, baseVal * 0.96f, baseVal * 1.08f, outerAa);
            });
        }

        static Sprite BuildTonearm()
        {
            const int w = 64, h = 140;
            var pivot = new Vector2(46f, 120f);
            var elbow = new Vector2(40f, 52f);
            var head = new Vector2(20f, 18f);
            return Make(w, h, (x, y) =>
            {
                var p = new Vector2(x + .5f, y + .5f);
                var dPivot = Vector2.Distance(p, pivot);
                var dArm1 = SegmentDistance(p, pivot, elbow);
                var dArm2 = SegmentDistance(p, elbow, head);
                var dHead = SegmentDistance(p, head, head + new Vector2(-4f, -7f));
                var armA = Mathf.Clamp01(3.2f - Mathf.Min(dArm1, dArm2));
                var headA = Mathf.Clamp01(5.2f - dHead);
                var pivotA = Mathf.Clamp01(11f - dPivot);
                var a = Mathf.Max(pivotA, Mathf.Max(armA, headA));
                if (a <= 0.01f) return Color.clear;
                var col = dHead < 5.5f
                    ? new Color(0.2f, 0.24f, 0.28f, a)
                    : Color.Lerp(new Color(0.85f, 0.68f, 0.28f, a), new Color(1f, 0.92f, 0.65f, a), Mathf.Clamp01(1f - dPivot / 14f) * 0.6f);
                return col;
            });
        }

        // ---------- helpers ----------

        static Sprite Make(int w, int h, System.Func<int, int, Color> pixel, Vector4 border = default)
        {
            var tex = new Texture2D(w, h, TextureFormat.RGBA32, false)
            {
                wrapMode = TextureWrapMode.Clamp,
                filterMode = FilterMode.Bilinear,
                hideFlags = HideFlags.DontSave
            };
            var px = new Color[w * h];
            for (var y = 0; y < h; y++)
            for (var x = 0; x < w; x++)
                px[y * w + x] = pixel(x, y);
            tex.SetPixels(px);
            tex.Apply(false, true);
            var sprite = Sprite.Create(tex, new Rect(0, 0, w, h), new Vector2(.5f, .5f), 100f, 0, SpriteMeshType.FullRect, border);
            sprite.hideFlags = HideFlags.DontSave;
            return sprite;
        }

        /// <summary>Signed distance to a rounded rect's edge; positive inside.</summary>
        static float RoundedRectDistance(float x, float y, float w, float h, float r)
        {
            var qx = Mathf.Abs(x - w * .5f) - (w * .5f - r);
            var qy = Mathf.Abs(y - h * .5f) - (h * .5f - r);
            var outside = new Vector2(Mathf.Max(qx, 0), Mathf.Max(qy, 0)).magnitude + Mathf.Min(Mathf.Max(qx, qy), 0f);
            return r - outside;
        }

        static float SegmentDistance(Vector2 p, Vector2 a, Vector2 b)
        {
            var ab = b - a;
            var t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / Mathf.Max(ab.sqrMagnitude, 1e-4f));
            return Vector2.Distance(p, a + ab * t);
        }

        static bool InTriangle(Vector2 p, Vector2 a, Vector2 b, Vector2 c)
        {
            float Cross(Vector2 u, Vector2 v, Vector2 w) => (v.x - u.x) * (w.y - u.y) - (v.y - u.y) * (w.x - u.x);
            var d1 = Cross(a, b, p); var d2 = Cross(b, c, p); var d3 = Cross(c, a, p);
            var neg = d1 < 0 || d2 < 0 || d3 < 0; var pos = d1 > 0 || d2 > 0 || d3 > 0;
            return !(neg && pos);
        }

        static float Fbm(float x, float y)
        {
            float sum = 0, amp = 0.5f, freq = 1f;
            for (var i = 0; i < 4; i++)
            {
                sum += Mathf.PerlinNoise(x * freq + 13.1f, y * freq + 7.7f) * amp;
                freq *= 2.1f; amp *= 0.5f;
            }
            return sum / 0.9375f;
        }
    }
}
