using UnityEngine;

namespace SecretSanta.Config
{
    /// <summary>
    /// Loads AwsConfigLocal (gitignored, real values) if it exists, otherwise the committed AwsConfig.
    /// </summary>
    public static class AwsConfigProvider
    {
        public const string LocalResourceName = "AwsConfigLocal";
        public const string SharedResourceName = "AwsConfig";

        static AwsConfig _current;

        public static AwsConfig Current
        {
            get
            {
                if (_current != null) return _current;

                _current = Resources.Load<AwsConfig>(LocalResourceName);
                if (_current == null) _current = Resources.Load<AwsConfig>(SharedResourceName);
                if (_current == null)
                {
                    Debug.LogWarning("[Config] No AwsConfig asset found. Running on mocks. " +
                                     "Use the menu Secret Santa > Apply Project Settings to create one.");
                    _current = ScriptableObject.CreateInstance<AwsConfig>();
                }
                return _current;
            }
        }
    }
}
