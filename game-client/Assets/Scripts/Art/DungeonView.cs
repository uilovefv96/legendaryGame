using System.Linq;
using Legendary.Protocol;
using UnityEngine;
using UnityEngine.Tilemaps;

/// <summary>废弃哨站的地形、实体和预警。坐标、挡路规则和伤害仍由 Java 决定。</summary>
public sealed class DungeonView : MonoBehaviour
{
    private Camera sceneCamera;
    private Vector3 villageCameraPosition;
    private float villageCameraSize;
    private Color villageCameraColor;
    private Tile[] grass;
    private Tile waterTile;
    private Tile trailTile;
    private SpriteRenderer player;
    private KnightAttackAnimation knightAttack;
    private SpriteRenderer enemy;
    private SpriteRenderer enemyHealth;
    private SpriteRenderer bridgeGate;
    private SpriteRenderer warning;
    private AudioSource music;
    private AudioClip courtyardMusic;
    private AudioClip bossMusic;
    private Texture2D pixelTexture;
    private Sprite pixel;
    private string enemyId;
    private int enemyHp;
    private float hitFlashUntil;
    private Color enemyTint = Color.white;
    private SpriteRenderer impact;
    private Sprite[] castFrames;
    private Sprite[] impactFrames;
    private DungeonWarning previousWarning;
    private float castStarted;
    private float impactStarted;
    private ulong runId;
    private bool playerFlipped;

    public bool Muted
    {
        get => music.mute;
        set
        {
            if (value == music.mute) return;
            music.mute = value;
            PlayerPrefs.SetInt("OutpostMusicMuted", value ? 1 : 0);
        }
    }

    private void Awake()
    {
        sceneCamera = Camera.main;
        if (sceneCamera != null)
        {
            villageCameraPosition = sceneCamera.transform.position;
            villageCameraSize = sceneCamera.orthographicSize;
            villageCameraColor = sceneCamera.backgroundColor;
            sceneCamera.backgroundColor = new Color32(58, 133, 138, 255);
        }
        BuildTerrain();
        pixelTexture = new Texture2D(1, 1) { filterMode = FilterMode.Point };
        pixelTexture.SetPixel(0, 0, Color.white);
        pixelTexture.Apply();
        pixel = Sprite.Create(pixelTexture, new Rect(0, 0, 1, 1), Vector2.one * 0.5f, 1);
        warning = Place("BossWarning", pixel, 0, 0, 7);
        warning.gameObject.SetActive(false);

        player = Place("OutpostPlayer", TinySwordsSprites.Load("LocalKnight"), 0, 0, 14);
        knightAttack = player.gameObject.AddComponent<KnightAttackAnimation>();
        enemy = Place("OutpostEnemy", TinySwordsSprites.Load("TorchMonster"), 3, 0, 13);
        var castSheet = TinySwordsSprites.Load("OutpostBossCast").texture;
        castFrames = OutpostFrames.Read(castSheet, 0, 7, new Vector2(0.5f, 0.33f), 80);
        var blastSheet = TinySwordsSprites.Load("OutpostBlast").texture;
        impactFrames = OutpostFrames.Read(blastSheet, 0, blastSheet.width / 192, Vector2.one * 0.5f, 48);
        impact = Place("BossImpact", impactFrames[0], 0, 0, 16);
        impact.gameObject.SetActive(false);
        var healthTrack = Place("EnemyHealthTrack", pixel, 0, 0, 18, enemy.transform);
        healthTrack.color = new Color32(40, 29, 35, 255);
        healthTrack.transform.localScale = new Vector3(0.86f, 0.10f, 1);
        enemyHealth = Place("EnemyHealth", pixel, 0, 0, 19, healthTrack.transform);
        enemyHealth.color = new Color32(242, 127, 80, 255);

        music = gameObject.AddComponent<AudioSource>();
        music.playOnAwake = false;
        music.loop = true;
        music.spatialBlend = 0;
        music.volume = 0.27f;
        music.mute = PlayerPrefs.GetInt("OutpostMusicMuted") != 0;
        courtyardMusic = Resources.Load<AudioClip>("Outpost/CourtyardLoop");
        bossMusic = Resources.Load<AudioClip>("Outpost/BossLoop");
    }

    private void BuildTerrain()
    {
        var grid = new GameObject("OutpostGrid", typeof(Grid));
        grid.transform.SetParent(transform, false);
        // 游戏坐标表示格子中心，Tilemap 默认格心在 (0.5, 0.5)。
        grid.transform.localPosition = new Vector3(-0.5f, -0.5f);
        var waterLayer = new GameObject("OutpostWater", typeof(Tilemap), typeof(TilemapRenderer));
        waterLayer.transform.SetParent(grid.transform, false);
        waterLayer.GetComponent<TilemapRenderer>().sortingOrder = -26;
        var water = waterLayer.GetComponent<Tilemap>();
        waterTile = ScriptableObject.CreateInstance<Tile>();
        waterTile.sprite = TinySwordsSprites.Load("OutpostWater");
        waterTile.colliderType = Tile.ColliderType.None;
        var waterBounds = new BoundsInt(-14, -10, 0, 40, 22, 1);
        water.SetTilesBlock(waterBounds, Enumerable.Repeat<TileBase>(waterTile, waterBounds.size.x * waterBounds.size.y).ToArray());
        var layer = new GameObject("OutpostGrass", typeof(Tilemap), typeof(TilemapRenderer));
        layer.transform.SetParent(grid.transform, false);
        layer.GetComponent<TilemapRenderer>().sortingOrder = -20;
        var terrain = layer.GetComponent<Tilemap>();
        grass = new Tile[10];
        for (int i = 0; i < grass.Length; i++)
        {
            grass[i] = ScriptableObject.CreateInstance<Tile>();
            grass[i].sprite = TinySwordsSprites.Load("OutpostGrass" + i);
            grass[i].colliderType = Tile.ColliderType.None;
        }
        // 主岛先铺连续的战斗平地，再把悬崖和高台排在不可走的外围。
        Island(terrain, -3, 2, -3, 4);
        Island(terrain, -5, -4, -2, 2);
        Island(terrain, -2, 1, -4, -4);
        Island(terrain, 6, 12, -3, 3);
        Island(terrain, 10, 13, -1, 1);
        Island(terrain, 7, 8, -4, -4);
        Island(terrain, -5, -5, -4, -4);
        Island(terrain, 13, 13, -3, -3);

        Tilemap terrace = CreateTerrainLayer("OutpostTerraces", grid.transform, -14);
        terrace.color = new Color32(151, 191, 149, 255);
        Island(terrace, -4, 0, 3, 5, -15);
        Island(terrace, 1, 2, 4, 5, -15);
        Tilemap summit = CreateTerrainLayer("OutpostSummits", grid.transform, -12);
        Island(summit, -3, -1, 5, 6, -13);
        Island(summit, 9, 11, 3, 4, -13);

        var road = new GameObject("OutpostTrail", typeof(Tilemap), typeof(TilemapRenderer));
        road.transform.SetParent(grid.transform, false);
        road.GetComponent<TilemapRenderer>().sortingOrder = -19;
        var trail = ScriptableObject.CreateInstance<Tile>();
        trail.sprite = TinySwordsSprites.Load("Road");
        trail.color = new Color32(155, 120, 83, 255);
        trail.colliderType = Tile.ColliderType.None;
        trailTile = trail;
        var path = road.GetComponent<Tilemap>();
        foreach (int x in new[] { 1, 2, 6, 7 })
            path.SetTile(new Vector3Int(x, 0, 0), trail);

        var deck = Prop("OutpostBridge", "OutpostBridge", 4, 0, -16);
        deck.transform.localScale = new Vector3(1.56f, 1.10f, 1f);
        bridgeGate = Prop("BridgeGate", "OutpostBarricade", 2.8f, 0.04f, 9);
        bridgeGate.transform.localScale = Vector3.one * 0.8f;
        Prop("CollapsedTower", "OutpostRuins", -2.2f, 4.8f, 2);
        Prop("WatchTower", "OutpostTower", 10.7f, 3.8f, 2);
        Prop("WestTree", "Tree", -3.9f, 0.8f, 3);
        Prop("EastTree", "Tree", 12.45f, -1.05f, 4);
        Prop("SummitTree", "Tree", -3.15f, 5.7f, 3);
        Prop("WestMushrooms", "Mushrooms", 0.58f, -2.65f, 1);
        Prop("EastMushrooms", "Mushrooms", 7.25f, -2.75f, 1);
        Prop("WestRocks", "OutpostRocks", 3.3f, 2.65f, -24);
        Prop("EastRocks", "OutpostRocks", 12.9f, -2.6f, -24);
        Prop("ChannelRocks", "OutpostRocks", 4.4f, -1.95f, -24);
    }

    private static Tilemap CreateTerrainLayer(string name, Transform grid, int order)
    {
        var layer = new GameObject(name, typeof(Tilemap), typeof(TilemapRenderer));
        layer.transform.SetParent(grid, false);
        layer.GetComponent<TilemapRenderer>().sortingOrder = order;
        return layer.GetComponent<Tilemap>();
    }

    private void Island(Tilemap terrain, int left, int right, int bottom, int top, int cliffOrder = -22)
    {
        for (int x = left; x <= right; x++)
        {
            for (int y = bottom; y <= top; y++)
            {
                int column = left == right ? 1 : x == left ? 0 : x == right ? 2 : 1;
                int row = bottom == top ? 1 : y == top ? 0 : y == bottom ? 2 : 1;
                terrain.SetTile(new Vector3Int(x, y, 0), grass[left == right && bottom == top ? 9 : row * 3 + column]);
            }
            if (left != right || bottom != top)
                Prop("CliffFace", "OutpostCliff" + (x == left ? 0 : x == right ? 2 : 1), x, bottom - 0.71f, cliffOrder);
        }
    }

    public void Apply(DungeonState state)
    {
        if (runId != state.RunId)
        {
            runId = state.RunId;
            previousWarning = null;
            impact.gameObject.SetActive(false);
            knightAttack.ResetPose();
            playerFlipped = false;
        }
        else if (state.X != player.transform.position.x) playerFlipped = state.X < player.transform.position.x;
        bool east = state.Phase == DungeonPhase.Boss || state.Phase == DungeonPhase.Cleared || state.Phase == DungeonPhase.Failed;
        if (sceneCamera != null)
        {
            sceneCamera.orthographicSize = Mathf.Max(5.65f, 7.7f / sceneCamera.aspect);
            sceneCamera.transform.position = new Vector3(east ? 9.25f : 0.8f, east ? 0.3f : 1.1f, villageCameraPosition.z);
        }
        bridgeGate.gameObject.SetActive(state.Phase == DungeonPhase.Courtyard);
        if (!knightAttack.IsPlaying) player.flipX = playerFlipped;
        player.transform.position = new Vector3(state.X, state.Y);
        player.color = state.Phase == DungeonPhase.Failed ? new Color32(175, 153, 153, 255) : Color.white;

        MonsterSnapshot monster = state.Monsters.FirstOrDefault();
        enemy.gameObject.SetActive(monster != null);
        if (monster != null)
        {
            // 当前合同每阶段最多一只活怪。实体换代才切图，受击只更新表现和血条。
            bool boss = monster.MonsterId.StartsWith("boss-", System.StringComparison.Ordinal);
            enemyTint = boss && !state.BossVulnerable ? new Color32(183, 204, 231, 255) : Color.white;
            if (enemyId != monster.MonsterId)
            {
                enemyId = monster.MonsterId;
                hitFlashUntil = 0;
                enemy.sprite = TinySwordsSprites.Load(boss ? "OutpostBoss" : "TorchMonster");
                enemy.transform.localScale = Vector3.one * (boss ? 1.38f : 1f);
            }
            else if (monster.Health < enemyHp) hitFlashUntil = Time.unscaledTime + 0.16f;
            enemyHp = monster.Health;
            enemy.transform.position = new Vector3(monster.X, monster.Y);
            enemyHealth.transform.parent.localPosition = new Vector3(0, enemy.sprite.bounds.max.y + 0.13f);
            float healthFraction = monster.Health / (boss ? 50f : 20f);
            enemyHealth.transform.localScale = new Vector3(healthFraction, 0.70f, 1);
            enemyHealth.transform.localPosition = new Vector3((healthFraction - 1) * 0.5f, 0);
        }

        // 只在预警边沿触发。移动回包也带同一个预警，不能每收到一份快照就从头播。
        if (state.Warning != null && previousWarning == null)
        {
            castStarted = Time.unscaledTime;
            enemy.sprite = castFrames[0];
        }
        else if (previousWarning != null && state.Warning == null)
        {
            if (state.BossVulnerable || state.Phase == DungeonPhase.Failed)
            {
                impact.transform.position = new Vector3(previousWarning.X, previousWarning.Y);
                impact.sprite = impactFrames[0];
                impactStarted = Time.unscaledTime;
                impact.gameObject.SetActive(true);
            }
            if (monster != null) enemy.sprite = TinySwordsSprites.Load("OutpostBoss");
        }
        previousWarning = state.Warning;
        warning.gameObject.SetActive(state.Warning != null);
        if (state.Warning != null)
        {
            var area = state.Warning;
            warning.transform.position = new Vector3(area.X, area.Y);
            warning.transform.localScale = Vector3.one * (area.Radius * 2 + 1);
        }
        SetMusic(state.Phase switch
        {
            DungeonPhase.Cleared or DungeonPhase.Failed => null,
            DungeonPhase.Boss => bossMusic,
            _ => courtyardMusic
        });
    }

    private void Update()
    {
        if (warning.gameObject.activeSelf)
        {
            warning.color = new Color(1f, 0.20f, 0.08f, 0.39f + Mathf.Sin(Time.unscaledTime * 19f) * 0.10f);
            int frame = Mathf.Min((int)((Time.unscaledTime - castStarted) * 6f), castFrames.Length - 1);
            enemy.sprite = castFrames[frame];
        }
        if (impact.gameObject.activeSelf)
        {
            int frame = (int)((Time.unscaledTime - impactStarted) * 18f);
            if (frame < impactFrames.Length) impact.sprite = impactFrames[frame];
            else impact.gameObject.SetActive(false);
        }
        enemy.color = Time.unscaledTime < hitFlashUntil ? new Color32(255, 170, 126, 255) : enemyTint;
    }

    public void PlayAttack(Direction direction) => knightAttack.Play(direction);

    private void SetMusic(AudioClip clip)
    {
        if (music.clip == clip) return;
        music.Stop();
        music.clip = clip;
        if (clip != null) music.Play();
    }

    private SpriteRenderer Prop(string name, string sprite, float x, float y, int order) =>
        Place(name, TinySwordsSprites.Load(sprite), x, y, order);

    private SpriteRenderer Place(string name, Sprite sprite, float x, float y, int order, Transform parent = null)
    {
        var item = new GameObject(name, typeof(SpriteRenderer));
        item.transform.SetParent(parent == null ? transform : parent, false);
        item.transform.localPosition = new Vector3(x, y);
        var renderer = item.GetComponent<SpriteRenderer>();
        renderer.sprite = sprite;
        renderer.sortingOrder = order;
        return renderer;
    }

    public void Close()
    {
        music.Stop();
        gameObject.SetActive(false);
        if (sceneCamera == null) return;
        sceneCamera.transform.position = villageCameraPosition;
        sceneCamera.orthographicSize = villageCameraSize;
        sceneCamera.backgroundColor = villageCameraColor;
    }

    private void OnDestroy()
    {
        if (grass != null) foreach (Tile tile in grass) Destroy(tile);
        Destroy(waterTile);
        Destroy(trailTile);
        Destroy(pixel);
        Destroy(pixelTexture);
        if (castFrames != null) foreach (Sprite frame in castFrames) Destroy(frame);
        if (impactFrames != null) foreach (Sprite frame in impactFrames) Destroy(frame);
    }
}
