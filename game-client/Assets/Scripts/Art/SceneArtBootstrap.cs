using UnityEngine;
using UnityEngine.Tilemaps;

/// <summary>村口的表现层。瓦片和道具不参与服务端碰撞或坐标判定。</summary>
public sealed class SceneArtBootstrap : MonoBehaviour
{
    private static readonly Color GrassTint = new Color(0.66f, 0.78f, 0.72f);
    private static readonly Color RoadTint = new Color(0.82f, 0.71f, 0.55f);
    private readonly Tile[] tiles = new Tile[4];
    private Transform villageArt;

    private void Awake()
    {
        villageArt = new GameObject("VillageArt").transform;
        villageArt.SetParent(transform, false);
        var grid = new GameObject("VillageGrid", typeof(Grid));
        grid.transform.SetParent(villageArt, false);
        // Unity 的瓦片中心默认在半格处，平移网格使瓦片中心与服务端整数坐标对齐。
        grid.transform.localPosition = new Vector3(-0.5f, -0.5f, 0f);
        Tilemap ground = CreateLayer("VillageGrass", grid.transform, -20, GrassTint);
        Tilemap road = CreateLayer("VillageRoad", grid.transform, -19, RoadTint);
        tiles[0] = CreateTile("Grass");
        tiles[1] = CreateTile("Road");
        tiles[2] = CreateTile("RoadNorth");
        tiles[3] = CreateTile("RoadSouth");

        for (int x = -16; x <= 16; x++)
        {
            for (int y = -7; y <= 7; y++) ground.SetTile(new Vector3Int(x, y, 0), tiles[0]);
            int center = x < -5 ? -1 : x > 5 ? 1 : 0;
            road.SetTile(new Vector3Int(x, center, 0), tiles[1]);
            road.SetTile(new Vector3Int(x, center + 1, 0), tiles[2]);
            road.SetTile(new Vector3Int(x, center - 1, 0), tiles[3]);
        }

        Place("VillageHouse", "House", -2.9f, 2.65f, 1.1f, 0);
        Place("VillageHouseEast", "House", 4.3f, 3.65f, 1.0f, -1);
        Place("TreeWest", "Tree", -6.5f, 2.25f, 1.25f, 1);
        Place("TreeWestRear", "Tree", -4.9f, 4.1f, 1.05f, -2);
        Place("TreeEastRear", "Tree", 6.8f, 4.25f, 1.3f, -2);
        Place("TreeEast", "Tree", 6.1f, -2.85f, 1.2f, 1);
        Place("TreeSouth", "Tree", -5.5f, -3.55f, 1.35f, 1);
        Place("TreeSouthEdge", "Tree", -7.05f, -4.1f, 1.0f, 1);
        Place("MushroomsWest", "Mushrooms", -4.2f, -2.55f, 1.0f, 2);
        Place("MushroomsEast", "Mushrooms", 3.35f, -1.8f, 0.8f, 2);
        Place("MushroomsNorth", "Mushrooms", 1.9f, 2.45f, 1.2f, 2);
    }

    private static Tilemap CreateLayer(string name, Transform grid, int order, Color tint)
    {
        var layer = new GameObject(name, typeof(Tilemap), typeof(TilemapRenderer));
        layer.transform.SetParent(grid, false);
        layer.GetComponent<TilemapRenderer>().sortingOrder = order;
        var map = layer.GetComponent<Tilemap>();
        map.color = tint;
        return map;
    }

    private static Tile CreateTile(string spriteName)
    {
        var tile = ScriptableObject.CreateInstance<Tile>();
        tile.sprite = TinySwordsSprites.Load(spriteName);
        tile.colliderType = Tile.ColliderType.None;
        return tile;
    }

    private void Place(string objectName, string spriteName, float x, float y, float scale, int order)
    {
        var prop = new GameObject(objectName, typeof(SpriteRenderer));
        prop.transform.SetParent(villageArt, false);
        prop.transform.localPosition = new Vector3(x, y, 0f);
        prop.transform.localScale = Vector3.one * scale;
        var renderer = prop.GetComponent<SpriteRenderer>();
        renderer.sprite = TinySwordsSprites.Load(spriteName);
        renderer.sortingOrder = order;
    }

    public void SetVisible(bool visible) => villageArt.gameObject.SetActive(visible);

    private void OnDestroy()
    {
        foreach (Tile tile in tiles) if (tile != null) Destroy(tile);
    }
}
