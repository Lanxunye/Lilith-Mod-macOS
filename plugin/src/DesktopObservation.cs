using System;
using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace LilithMod;

// Pure observation types shared with managed tests. No game state is changed.
internal sealed class DesktopSelfState
{
    public string action { get; set; } = "unknown";
    public string action_name { get; set; } = "";
    public string action_label { get; set; } = "尚未读取动作";
    public string animation { get; set; } = "";
    public string action_source { get; set; } = "unknown";
    public bool? visible { get; set; }
    public bool dragging { get; set; }
}

internal sealed class DesktopObservedEvent
{
    public string id { get; set; } = Guid.NewGuid().ToString();
    public string type { get; set; } = "";
    public long at { get; set; }
    public string source { get; set; } = "";
    public string state { get; set; } = "";
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? action { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? action_name { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? action_label { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? animation { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? text { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? node_id { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public string? language { get; set; }
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] public bool? complete { get; set; }
}

internal static class DesktopActionMeaning
{
    private static readonly Dictionary<string, string> Labels = new(StringComparer.Ordinal)
    {
        ["Yawn"] = "打哈欠", ["SmallYawn"] = "轻轻打哈欠", ["PerkYawn"] = "打哈欠",
        ["Stretch"] = "伸懒腰", ["CoverBlanket"] = "盖被子的动作（发起者未确认）",
        ["Music"] = "听歌动作", ["Sleep"] = "睡眠动作", ["Think"] = "思考动作",
        ["Greet"] = "打招呼", ["LazyWave"] = "挥手", ["Clap"] = "拍手",
        ["RubEyes"] = "揉眼睛", ["RubFace"] = "揉脸", ["RubHead"] = "揉头动作（发起者未确认）",
        ["PillowLie"] = "枕边躺卧动作", ["Drowsy"] = "困倦动作", ["DrowsySlump"] = "困倦垂身动作",
        ["StandUp"] = "起身", ["LieStandUp"] = "从躺卧中起身", ["SofaStandUp"] = "从沙发起身"
    };
    internal static string Label(string raw, string category)
        => Labels.TryGetValue(raw, out string? label) ? label : category switch
        {
            "drag" => "正被拖动", "fall" => "下落动作", "sleep" => "正在睡眠",
            "sit" => "坐姿", "lie" => "躺卧姿态", "walk" => "正在走动",
            "music" => "听歌动作", "interaction" => "互动动作（具体来源以事件为准）",
            "stand" => "站立", "idle" => "待机", _ => "动作尚未确认"
        };
    internal static string Signature(DesktopSelfState s)
        => s.action + ":" + (Labels.ContainsKey(s.action_name) ? s.action_name : "");
}

internal sealed class DesktopDialogueSample
{
    public string Key = "", Text = "", NodeId = "", Language = "zh-CN", Source = "native_random";
    public bool Complete;
}

// One episode survives typewriter updates and repaint. Only visible text enters
// events. A later genuine repetition gets a new UUID, even with identical words.
internal sealed class DesktopDialogueTracker
{
    private DesktopDialogueSample? _sample;
    private string _id = "";
    private bool _completed;
    private string _lastSentText = "";
    private long _lastPartialAt;
    internal IReadOnlyList<DesktopObservedEvent> Observe(DesktopDialogueSample? sample, long at)
    {
        var events = new List<DesktopObservedEvent>();
        if (_sample != null && (sample == null || sample.Key != _sample.Key))
        {
            if (!_completed) events.Add(Event("interrupted", _sample, at, false));
            _sample = null;
        }
        if (sample == null) return events;
        if (_sample == null)
        {
            _id = Guid.NewGuid().ToString(); _completed = false;
            _lastSentText = ""; _lastPartialAt = at;
            events.Add(Event("started", sample, at, false));
        }
        _sample = sample;
        if (sample.Complete && !_completed && sample.Text.Length > 0)
        {
            events.Add(Event("displayed", sample, at, true)); _completed = true;
        }
        else if (!_completed && sample.Text != _lastSentText && at - _lastPartialAt >= 2000)
        {
            events.Add(Event("started", sample, at, false)); _lastPartialAt = at;
        }
        return events;
    }
    private DesktopObservedEvent Event(string state, DesktopDialogueSample sample, long at, bool complete)
    {
        string text = sample.Text.Length <= 2000 ? sample.Text : sample.Text.Substring(0, 2000);
        _lastSentText = text;
        return new DesktopObservedEvent { id = _id, type = "dialogue", at = at, source = sample.Source,
            state = state, text = text, complete = complete, node_id = sample.NodeId, language = sample.Language };
    }
}
