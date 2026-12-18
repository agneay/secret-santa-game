using UnityEditor;
using UnityEngine;

namespace SecretSanta.EditorTools
{
    public static class ElfAssetAudit
    {
        public static void Report()
        {
            const string path = "Assets/_Project/Art/Characters/Elf.glb";
            foreach (var asset in AssetDatabase.LoadAllAssetsAtPath(path))
                Debug.Log($"[ElfAsset] {asset.GetType().Name}: {asset.name}");
        }
    }
}
