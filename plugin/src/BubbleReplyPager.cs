using System;
using System.Collections.Generic;
using System.Globalization;

namespace LilithMod;

// Presentation only: the original reply is archived once, without page markers.
internal sealed class BubbleReplyPage
{
    internal string Text { get; }
    internal int DurationMs { get; }
    internal string Emotion { get; }
    internal BubbleReplyPage(string text, int durationMs, string emotion = "neutral") { Text = text; DurationMs = durationMs; Emotion = emotion; }
}

internal sealed class BubbleReplyPager
{
    internal const int ContentLines = 2;
    private readonly List<BubbleReplyPage> _pages = new();
    private int _index;
    private double _nextAt;
    internal string Emotion { get; private set; } = "neutral";
    internal bool HasPending => _index < _pages.Count;

    internal static IReadOnlyList<BubbleReplyPage> Plan(string text, string locale, int durationMs)
    {
        // Treat model output as literal text, including TMP formatting syntax.
        string wrapped = DialogueTextFormatter.WrapForLocale((text ?? "").Replace('<', '＜').Replace('>', '＞'), locale).Trim();
        if (wrapped.Length == 0) return Array.Empty<BubbleReplyPage>();
        string[] lines = wrapped.Split('\n');
        var bodies = new List<string>();
        for (int start = 0; start < lines.Length; start += ContentLines)
        {
            string body = string.Join("\n", lines, start, Math.Min(ContentLines, lines.Length - start)).Trim();
            if (body.Length > 0) bodies.Add(body);
        }
        var pages = new List<BubbleReplyPage>();
        for (int i = 0; i < bodies.Count; i++)
        {
            string body = bodies[i];
            int characters = StringInfo.ParseCombiningCharacters(body).Length;
            int displayMs = Math.Clamp(Math.Max(durationMs / bodies.Count, 2000 + characters * 110), 4000, 18000);
            string display = bodies.Count > 1 ? body + "\n(" + (i + 1) + "/" + bodies.Count + ")" : body;
            pages.Add(new BubbleReplyPage(display, displayMs));
        }
        return pages;
    }

    internal void Begin(string text, string locale, string emotion, int durationMs, double now)
    {
        Clear(); Append(text, locale, emotion, durationMs, now);
    }
    internal void Append(string text, string locale, string emotion, int durationMs, double now)
    {
        if (_pages.Count == 0) _nextAt = now;
        foreach (BubbleReplyPage page in Plan(text, locale, durationMs))
            _pages.Add(new BubbleReplyPage(page.Text, page.DurationMs, emotion));
    }
    internal BubbleReplyPage? Take(double now)
    {
        if (_index >= _pages.Count || now < _nextAt) return null;
        BubbleReplyPage page = _pages[_index++];
        Emotion = page.Emotion;
        // Let the native bubble finish fading; never replay several overdue pages at once.
        _nextAt = now + page.DurationMs / 1000.0 + 0.4;
        return page;
    }
    internal void Clear() { _pages.Clear(); _index = 0; _nextAt = 0; }
    internal static float FallbackHeight(string text)
        => Math.Clamp(20f + (text.Split('\n').Length * 34f), 64f, 180f);
}
