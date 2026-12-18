using System;
using UnityEngine;

namespace SecretSanta.Ui
{
    public enum CursorStyle { Gift, CandyCane, Snowflake, Normal }

    /// <summary>
    /// Per-device look-and-feel settings from the Account panel, saved in PlayerPrefs.
    /// Effects read these every frame or listen to <see cref="Changed"/>, so a change applies at once.
    /// </summary>
    public static class UserPrefs
    {
        const string FallingSnowKey = "ss.fx.fallingSnow";
        const string CursorSnowKey = "ss.fx.cursorSnow";
        const string CursorKey = "ss.cursor";

        public static event Action Changed;

        public static bool FallingSnow
        {
            get => PlayerPrefs.GetInt(FallingSnowKey, 1) == 1;
            set => Set(FallingSnowKey, value ? 1 : 0);
        }

        public static bool CursorSnow
        {
            get => PlayerPrefs.GetInt(CursorSnowKey, 1) == 1;
            set => Set(CursorSnowKey, value ? 1 : 0);
        }

        public static CursorStyle Cursor
        {
            get
            {
                var v = PlayerPrefs.GetInt(CursorKey, (int)CursorStyle.Gift);
                return Enum.IsDefined(typeof(CursorStyle), v) ? (CursorStyle)v : CursorStyle.Gift;
            }
            set => Set(CursorKey, (int)value);
        }

        static void Set(string key, int value)
        {
            if (PlayerPrefs.GetInt(key, int.MinValue) == value) return;
            PlayerPrefs.SetInt(key, value);
            PlayerPrefs.Save();
            Changed?.Invoke();
        }
    }
}
