using UnityEngine;

namespace WuxiaGame.WorldM1K
{
    /// <summary>
    /// M3 主线 A1 临川—清溪交界 PBR 材质包（存放于 .gitignore 忽略的 Art/Local/WorldM1K/ 并归入 Remote_World_M1K_Stitch 分包）。
    /// 直接持有材质引用，确保所有非 Resources 着色器在 Win64 / WebGL Player 构建中零裁切且首包 +0 B。
    /// </summary>
    public sealed class WorldM1KArtBundle : ScriptableObject
    {
        public GameObject[] routeKit;
        public Material[] routeMaterials;
        public Material mist;
        public Material terrainPbr;
        public Material stoneWallPbr;
        public Material flagstonePbr;
        public Material roofTilePbr;
        public Material woodPbr;
        public Material emissiveLantern;
        public Material waterCanal;
        public Material waterfall;
        public Material foliageBamboo;
        public Material foliageMaple;
        public Material foliageWillow;
        public Material foliageReed;
        public Material greyboxFallback;
    }
}
