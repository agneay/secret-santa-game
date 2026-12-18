using System;
using UnityEngine;

namespace SecretSanta.Ui
{
    /// <summary>
    /// Preset avatar definitions matching docs/integration-contracts.md ("Avatars").
    /// Loads optional sprites from Resources/Avatars/ and falls back to styled badges.
    /// </summary>
    public static class AvatarCatalog
    {
        public readonly struct Entry
        {
            public readonly string Key;
            public readonly string Label;
            public readonly string Code;
            public readonly Color Color;

            public Entry(string key, string label, string code, Color color)
            {
                Key = key; Label = label; Code = code; Color = color;
            }
        }

        public static readonly Entry[] Presets =
        {
            new Entry("avatar/elf", "Elf", "EL", new Color(0.18f, 0.68f, 0.45f)),
            new Entry("avatar/reindeer", "Reindeer", "RD", new Color(0.68f, 0.42f, 0.24f)),
            new Entry("avatar/snowman", "Snowman", "SM", new Color(0.36f, 0.68f, 0.96f)),
            new Entry("avatar/santa", "Santa", "SA", new Color(0.86f, 0.22f, 0.26f)),
            new Entry("avatar/gingerbread", "Gingerbread", "GB", new Color(0.82f, 0.54f, 0.24f)),
            new Entry("avatar/penguin", "Penguin", "PG", new Color(0.24f, 0.34f, 0.52f))
        };

        public static bool IsValidKey(string key) => Find(key) != null;

        public static Entry? Find(string key)
        {
            if (string.IsNullOrEmpty(key)) return null;
            foreach (var p in Presets)
                if (string.Equals(p.Key, key, StringComparison.Ordinal)) return p;
            return null;
        }

        public static string NextKey(string currentKey)
        {
            for (var i = 0; i < Presets.Length; i++)
                if (Presets[i].Key == currentKey)
                    return Presets[(i + 1) % Presets.Length].Key;
            return Presets[0].Key;
        }

        public static Sprite LoadSprite(string key)
        {
            if (string.IsNullOrEmpty(key)) return null;
            var name = key.StartsWith("avatar/") ? key.Substring("avatar/".Length) : key;
            return Resources.Load<Sprite>("Avatars/" + name);
        }
    }
}
