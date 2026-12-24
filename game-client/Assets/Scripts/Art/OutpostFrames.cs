using UnityEngine;

/// <summary>从固定 192 像素网格切帧。整个动作共用同一个脚底锚点。</summary>
internal static class OutpostFrames
{
    internal static Sprite[] Read(Texture2D sheet, int row, int count, Vector2 pivot, float pixelsPerUnit)
    {
        const int cell = 192;
        var frames = new Sprite[count];
        for (int i = 0; i < count; i++)
        {
            var rect = new Rect(i * cell, sheet.height - (row + 1) * cell, cell, cell);
            frames[i] = Sprite.Create(sheet, rect, pivot, pixelsPerUnit);
            frames[i].name = $"{sheet.name}-{row}-{i}";
        }
        return frames;
    }
}
