using System.Collections;
using System.Linq;
using Legendary.Client.App;
using Legendary.Protocol;
using NUnit.Framework;
using UnityEngine;
using UnityEngine.TestTools;

public sealed class UnityDungeonSmokeTest
{
    [UnityTest]
    public IEnumerator BossImpactChangesTheRenderedSprite()
    {
        var root = new GameObject("TestOutpost");
        var view = root.AddComponent<DungeonView>();
        try
        {
            var state = new DungeonState { RunId = 1, Phase = DungeonPhase.Boss, Health = 30 };
            state.Monsters.Add(new MonsterSnapshot { MonsterId = "boss-1", X = 10, Health = 50 });
            view.Apply(state);
            var boss = root.transform.Find("OutpostEnemy").GetComponent<SpriteRenderer>();
            var idle = boss.sprite;
            state.Warning = new DungeonWarning { X = 8, Radius = 1 };
            view.Apply(state);
            yield return null;
            Assert.That(boss.sprite, Is.Not.SameAs(idle), "预警出现时首领应进入施法动作");
            state.Warning = null;
            state.BossVulnerable = true;
            view.Apply(state);
            Assert.That(root.transform.Find("BossImpact").gameObject.activeSelf, Is.True);
        }
        finally
        {
            view.Close();
            Object.Destroy(root);
        }
    }

    [UnityTest]
    public IEnumerator PlaysOutpostAndStartsAnotherRunOverTcp()
    {
        yield return UnityTcpTestSettings.LoadMain(UnityTcpTestSettings.RequirePort());
        var player = Object.FindFirstObjectByType<GameClientBootstrap>();
        try
        {
            yield return Until(() => player.SceneReady, "进入村口");
            player.StartDungeon();
            yield return Until(() => player.Dungeon?.Phase == DungeonPhase.Courtyard, "进入前庭");
            ulong first = player.Dungeon.RunId;
            string guard = player.Dungeon.Monsters.Single().MonsterId;
            var view = Object.FindFirstObjectByType<DungeonView>();
            var music = view.GetComponent<AudioSource>();
            Assert.That(music.clip.name, Is.EqualTo("CourtyardLoop"));
            Assert.That(music.loop, Is.True);
            Assert.That(GameObject.Find("OutpostWater"), Is.Not.Null);
            Assert.That(GameObject.Find("OutpostTerraces"), Is.Not.Null);
            Assert.That(GameObject.Find("OutpostSummits"), Is.Not.Null);
            Assert.That(GameObject.Find("WatchTower").GetComponent<SpriteRenderer>().sprite.rect.width,
                Is.InRange(100f, 160f), "瞭望塔应是单帧，而不是整张动画图集");
            Assert.That(GameObject.Find("BridgeGate"), Is.Not.Null);
            Assert.That(GameObject.Find("VillageRoad"), Is.Null);
            for (int x = 1; x <= 2; x++) yield return Step(player, Direction.Right, x, 0);
            var knight = GameObject.Find("OutpostPlayer").GetComponent<SpriteRenderer>();
            var idle = knight.sprite;
            player.SendAttack(Direction.Right);
            Assert.That(knight.sprite, Is.Not.SameAs(idle), "按下普攻立即播放第一帧");
            Assert.That(player.Dungeon.Monsters.Single().Health, Is.EqualTo(20), "动画不在本地扣血");
            yield return Until(() => player.Dungeon.Monsters.Single().Health == 10, "首次攻击");
            yield return new WaitForSecondsRealtime(0.15f);
            player.SendAttack(Direction.Right);
            yield return Until(() => player.Dungeon.Phase == DungeonPhase.Bridge, "清怪开桥");
            Assert.That(GameObject.Find("BridgeGate"), Is.Null);
            for (int x = 3; x <= 9; x++) yield return Step(player, Direction.Right, x, 0);
            Assert.That(player.Dungeon.Phase, Is.EqualTo(DungeonPhase.Boss));
            Assert.That(music.clip.name, Is.EqualTo("BossLoop"));
            yield return Until(() => player.Dungeon.Warning != null, "首领蓄力");
            Assert.That(GameObject.Find("BossWarning"), Is.Not.Null);
            yield return Step(player, Direction.Up, 9, 1);
            yield return Step(player, Direction.Up, 9, 2);
            yield return Until(() => player.Dungeon.BossVulnerable, "躲开砸地，首领露出破绽");
            Assert.That(player.Dungeon.Health, Is.EqualTo(30));
            yield return Step(player, Direction.Down, 9, 1);
            yield return Step(player, Direction.Down, 9, 0);
            for (int i = 0; i < 5; i++)
            {
                player.SendAttack(Direction.Right);
                yield return new WaitForSecondsRealtime(0.15f);
            }
            yield return Until(() => player.Dungeon.Phase == DungeonPhase.Cleared, "通关");
            Assert.That(player.Dungeon.Monsters, Is.Empty);
            Assert.That(music.clip, Is.Null);

            player.StartDungeon();
            yield return Until(() => player.Dungeon.RunId != first, "再挑战");
            Assert.That(player.Dungeon.Monsters.Single().MonsterId, Is.Not.EqualTo(guard));
            Assert.That(player.Dungeon.Health, Is.EqualTo(30));
            Assert.That(music.clip.name, Is.EqualTo("CourtyardLoop"));
            player.ReturnToVillage();
            yield return Until(() => player.Dungeon == null && player.SceneReady, "返回村口");
            Assert.That(GameObject.Find("VillageRoad"), Is.Not.Null);
        }
        finally
        {
            player.Disconnect();
        }
    }

    private static IEnumerator Step(GameClientBootstrap player, Direction direction, int x, int y)
    {
        player.SendMove(direction);
        yield return Until(() => player.Dungeon.X == x && player.Dungeon.Y == y, $"移动到 ({x}, {y})");
        // 回包可能早于下一次服务端 Tick；等一拍，避免把测试输入挤进同一 Tick。
        yield return new WaitForSecondsRealtime(0.07f);
    }

    private static IEnumerator Until(System.Func<bool> condition, string step)
    {
        float deadline = Time.realtimeSinceStartup + 8;
        while (!condition() && Time.realtimeSinceStartup < deadline) yield return null;
        Assert.That(condition(), Is.True, step);
    }
}
