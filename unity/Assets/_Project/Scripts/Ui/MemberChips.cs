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
            h.padding = new RectOffset(10, 16, 8, 8);
            h.spacing = 14f;
            h.childAlignment = TextAnchor.MiddleLeft;
            h.childControlWidth = h.childControlHeight = true;
            h.childForceExpandWidth = h.childForceExpandHeight = false;
            var le = row.GetComponent<LayoutElement>();
            le.minHeight = le.preferredHeight = 62f;

            // avatar (preset sprite or preset badge, falling back to initials if null/unknown)
            var preset = AvatarCatalog.Find(avatarKey);
            var avatarSprite = preset != null ? AvatarCatalog.LoadSprite(avatarKey) : null;

            var avatar = new GameObject("Avatar", typeof(RectTransform), typeof(Image), typeof(LayoutElement));
            avatar.transform.SetParent(row.transform, false);
            var avatarImage = avatar.GetComponent<Image>();
            avatarImage.color = avatarSprite != null ? Color.white : (preset?.Color ?? ColourFor(displayName));
            if (avatarSprite != null)
            {
                avatarImage.sprite = avatarSprite;
                avatarImage.preserveAspect = true;
            }
            avatarImage.raycastTarget = false;
            var circle = avatar.AddComponent<RoundedImage>();
            circle.radius = 23f;
            if (avatarSprite == null) circle.Apply();
            var ale = avatar.GetComponent<LayoutElement>();
            ale.minWidth = ale.preferredWidth = 46f;
            ale.minHeight = ale.preferredHeight = 46f;
            if (avatarSprite == null)
            {
                var badgeText = preset?.Code ?? Initial(displayName);
                var initial = NewText("Initial", avatar.transform, badgeText, preset != null ? 18 : 24, UiFonts.Display,
                    Color.white, TextAnchor.MiddleCenter);
                var irt = initial.rectTransform;
                irt.anchorMin = Vector2.zero;
                irt.anchorMax = Vector2.one;
                irt.offsetMin = irt.offsetMax = Vector2.zero;
            }

            // name
            var name = NewText("Name", row.transform, displayName + detail, 24, UiFonts.Bold, UiPalette.Snow,
                TextAnchor.MiddleLeft);
            name.resizeTextForBestFit = true;
            name.resizeTextMinSize = 14;
            name.resizeTextMaxSize = 24;
            var nle = name.gameObject.AddComponent<LayoutElement>();
            nle.flexibleWidth = 1f;
            nle.minHeight = 30f;

            if (tags != null)
                foreach (var (text, colour) in tags)
                    Tag(row.transform, text, colour);

            return row;
        }

        static void Tag(Transform parent, string text, Color colour)
        {
            var go = new GameObject("Tag " + text, typeof(RectTransform), typeof(Image), typeof(HorizontalLayoutGroup));
            go.transform.SetParent(parent, false);
            var image = go.GetComponent<Image>();
            image.color = new Color(colour.r, colour.g, colour.b, 0.22f);
            image.raycastTarget = false;
            var r = go.AddComponent<RoundedImage>();
            r.radius = 14f;
            r.Apply();
            var h = go.GetComponent<HorizontalLayoutGroup>();
            h.padding = new RectOffset(12, 12, 4, 4);
            h.childAlignment = TextAnchor.MiddleCenter;
            h.childControlWidth = h.childControlHeight = true;
            h.childForceExpandWidth = h.childForceExpandHeight = false;
            NewText("Text", go.transform, text, 16, UiFonts.Bold, colour, TextAnchor.MiddleCenter);
        }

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
