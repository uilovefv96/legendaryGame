using Legendary.Protocol;
using NUnit.Framework;
using UnityEngine;

public sealed class MonsterViewTest
{
    [Test]
    public void AppliesSnapshotPositionAndHealthToMonsterView()
    {
        GameObject monsterObject = new GameObject("MonsterViewTest");
        try
        {
            MonsterView view = monsterObject.AddComponent<MonsterView>();
            view.Apply(new MonsterSnapshot { MonsterId = "monster-1", X = 1, Y = 2, Health = 10 });
            Assert.That(monsterObject.transform.position, Is.EqualTo(new Vector3(1f, 2f, 0f)));
            StringAssert.Contains("HP-10", monsterObject.name);
        }
        finally
        {
            Object.DestroyImmediate(monsterObject);
        }
    }
}
