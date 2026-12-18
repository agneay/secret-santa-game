using UnityEngine;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>A big crystal snowflake icon that turns slowly (the sprite is generated, so WebGL shows it).</summary>
    [RequireComponent(typeof(Image))]
    public sealed class SnowflakeIcon : MonoBehaviour
    {
        public float spin = 8f;

        void Awake()
        {
            var image = GetComponent<Image>();
            image.sprite = WinterSprites.Snowflake;
            image.preserveAspect = true;
            image.raycastTarget = false;
        }

        void Update() => transform.localRotation = Quaternion.Euler(0, 0, Time.unscaledTime * spin);
    }
}
