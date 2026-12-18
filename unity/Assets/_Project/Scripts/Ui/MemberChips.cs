using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Builds the member rows of the lobby at runtime: a coloured avatar with the member's
    /// initial, their name, and little tags ("you", "organiser").
    /// </summary>
    public static class MemberChips
    {
        static readonly Color[] AvatarColours =
        {
            new Color(0.91f, 0.3f, 0.37f), new Color(0.18f, 0.68f, 0.53f), new Color(0.36f, 0.66f, 1f),
            new Color(0.98f, 0.68f, 0.24f), new Color(0.62f, 0.45f, 0.95f), new Color(0.95f, 0.45f, 0.72f)
        };

        public static readonly Color OrganiserTag = new Color(1f, 0.78f, 0.32f, 0.9f);
        public static readonly Color YouTag = new Color(0.45f, 0.8f, 1f, 0.85f);

        public static GameObject Create(Transform parent, string displayName, string detail,
            (string text, Color colour)[] tags, bool highlight, string avatarKey = null)
        {
            var row = new GameObject("Member " + displayName, typeof(RectTransform), typeof(Image),
                typeof(HorizontalLayoutGroup), typeof(LayoutElement));
            row.transform.SetParent(parent, false);
            var bg = row.GetComponent<Image>();
            bg.color = highlight ? new Color(1f, 0.85f, 0.4f, 0.26f) : new Color(0.75f, 0.9f, 1f, 0.09f);
            bg.raycastTarget = false;
            var rounded = row.AddComponent<RoundedImage>();
            rounded.radius = 22f;
            rounded.Apply();

            var h = row.GetComponent<HorizontalLayoutGroup>();
            h.padding = new RectOffset(8, 12, 7, 7);
            h.spacing = 12f;
            h.childAlignment = TextAnchor.MiddleLeft;
            h.childControlWidth = h.childControlHeight = true;
            h.childForceExpandWidth = h.childForceExpandHeight = false;
            var le = row.GetComponent<LayoutElement>();
            le.minHeight = le.preferredHeight = 64f;

            // avatar: the preset picture when there is one, else a coloured circle with initials
            var preset = AvatarCatalog.Find(avatarKey);
            var avatarSprite = preset != null ? AvatarCatalog.LoadSprite(avatarKey) : null;
            AvatarView.Create(row.transform, 46f, avatarSprite,
                preset?.Color ?? ColourFor(displayName), preset?.Code ?? Initial(displayName));

            // name, with the role underneath ("Organiser · You") instead of pills beside it, so the
            // row never needs more width than the column has
            var text = new GameObject("Text", typeof(RectTransform), typeof(VerticalLayoutGroup), typeof(LayoutElement));
            text.transform.SetParent(row.transform, false);
            var tle = text.GetComponent<LayoutElement>();
            tle.flexibleWidth = 1f;
            tle.minWidth = 0f;
            var tv = text.GetComponent<VerticalLayoutGroup>();
            tv.spacing = 0f;
            tv.childAlignment = TextAnchor.MiddleLeft;
            tv.childControlWidth = tv.childControlHeight = true;
            tv.childForceExpandWidth = true;
            tv.childForceExpandHeight = false;

            var name = NewText("Name", text.transform, displayName + detail, 22, UiFonts.Bold, UiPalette.Snow,
                TextAnchor.MiddleLeft);
            FitOneLine(name, 22, 13);

            var roles = new List<string>();
            if (tags != null)
                foreach (var (tag, colour) in tags)
                    roles.Add($"<color=#{ColorUtility.ToHtmlStringRGB(colour)}>{Capitalise(tag)}</color>");
            if (roles.Count > 0)
            {
                var role = NewText("Role", text.transform, string.Join("  ·  ", roles), 16, UiFonts.Bold,
                    UiPalette.Frost, TextAnchor.MiddleLeft);
                role.supportRichText = true;
                FitOneLine(role, 16, 11);
            }

            return row;
        }

        /// <summary>One line that shrinks to fit its width (never wraps, never spills into its neighbours).</summary>
        static void FitOneLine(Text t, int max, int min)
        {
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Truncate;
            t.resizeTextForBestFit = true;
            t.resizeTextMaxSize = max;
            t.resizeTextMinSize = min;
            var le = t.gameObject.AddComponent<LayoutElement>();
            le.minWidth = 0f;
            le.minHeight = le.preferredHeight = max + 6f;
        }

        static string Capitalise(string s) =>
            string.IsNullOrEmpty(s) ? s : char.ToUpperInvariant(s[0]) + s.Substring(1);

        static Text NewText(string name, Transform parent, string text, int size, Font font, Color colour, TextAnchor align)
        {
            var go = new GameObject(name, typeof(RectTransform), typeof(Text));
            go.transform.SetParent(parent, false);
            var t = go.GetComponent<Text>();
            t.text = text;
            t.font = font;
            t.fontSize = size;
            t.color = colour;
            t.alignment = align;
            t.horizontalOverflow = HorizontalWrapMode.Wrap;
            t.verticalOverflow = VerticalWrapMode.Overflow;
            t.raycastTarget = false;
            return t;
        }

        static string Initial(string name)
        {
            if (string.IsNullOrWhiteSpace(name)) return "?";
            return char.ToUpperInvariant(name.Trim()[0]).ToString();
        }

        static Color ColourFor(string name)
        {
            var hash = 0;
            if (!string.IsNullOrEmpty(name))
                foreach (var c in name) hash = hash * 31 + c;
            return AvatarColours[(hash & 0x7fffffff) % AvatarColours.Length];
        }
    }
}
