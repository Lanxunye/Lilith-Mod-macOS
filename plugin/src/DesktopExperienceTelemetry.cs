using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

namespace LilithMod;

internal static class DesktopExperienceTelemetry
{
    private static readonly string RunId = Guid.NewGuid().ToString();
    private static readonly long StartedAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
    private static readonly Queue<DesktopObservedEvent> Queue = new();
    private static readonly DesktopDialogueTracker Dialogue = new();
    private static readonly object Gate = new();
    private static DesktopSelfState _state = new();
    private static string _signature = "";
    private static string _actionId = "";
    private static DesktopSelfState? _actionStartState;
    private static long _seq;
    private static float _nextPoll, _nextSend;
    private static int _sending;
    private static bool _stopped;
    private static long Now => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    internal static void Tick(CompanionClient client, CancellationToken lifetime)
    {
        if (_stopped) return;
        if (Time.unscaledTime >= _nextPoll)
        {
            _nextPoll = Time.unscaledTime + .25f;
            try
            {
                DesktopSelfState next = ObserveState();
                string signature = DesktopActionMeaning.Signature(next);
                if (signature != _signature)
                {
                    if (_actionStartState != null) Enqueue(ActionEvent(_actionStartState, "ended"));
                    _actionId = Guid.NewGuid().ToString();
                    _actionStartState = next.action != "unknown" ? next : null;
                    if (_actionStartState != null) Enqueue(ActionEvent(next, _signature.Length == 0 ? "observed" : "started"));
                    _signature = signature;
                }
                _state = next;
                foreach (DesktopObservedEvent item in Dialogue.Observe(UserInterfacePatches.ObserveDesktopDialogue(), Now)) Enqueue(item);
            }
            catch
            {
                if (_actionStartState != null) Enqueue(ActionEvent(_actionStartState, "interrupted"));
                _actionStartState = null;
                _state = new DesktopSelfState(); _signature = "";
                // Never refresh an old posture with a new heartbeat after a read failure.
            }
        }
        if (Time.unscaledTime < _nextSend || Interlocked.CompareExchange(ref _sending, 1, 0) != 0) return;
        _nextSend = Time.unscaledTime + 1f;
        var batch = new List<DesktopObservedEvent>();
        lock (Gate) while (batch.Count < 24 && Queue.Count > 0)
        {
            DesktopObservedEvent item = Queue.Dequeue();
            if (Now - item.at <= 300000) batch.Add(item);
        }
        // Normal idle heartbeats are sent once per five seconds; events go promptly.
        if (batch.Count == 0) _nextSend = Time.unscaledTime + 5f;
        object packet = Packet(batch, true);
        _ = Deliver(client, packet, batch, lifetime);
    }
    private static DesktopSelfState ObserveState()
    {
        CharacterController? c = CharacterController.s_activeInstance;
        if (c == null) return new DesktopSelfState();
        string raw = c.ActionType.ToString();
        string action = c.IsDrag ? "drag" : c.IsInFallState ? "fall" : c.IsSleep ? "sleep"
            : c.IsLieDown ? "lie" : c.IsSit || c.IsSofaSit ? "sit"
            : c.IsWalkLeft || c.IsWalkRight ? "walk" : raw == "Music" ? "music"
            : c.IsInteracting ? "interaction" : c.IsIdle ? "idle" : raw != "None" ? "action" : "unknown";
        return new DesktopSelfState { action = action, action_name = raw, action_label = DesktopActionMeaning.Label(raw, action),
            animation = Animation(c), dragging = c.IsDrag, action_source = c.IsDrag ? "native_drag" : "native_state",
            // Active hierarchy doesn't prove macOS window visibility or user attention.
            visible = !c.gameObject.activeInHierarchy || c.IsHiddenAway || c.IsNeglectHidden ? false : null };
    }
    private static string Animation(CharacterController c)
    {
        try
        {
            object? skeleton = typeof(CharacterController).GetProperty("SkeletonAnimationInternal")?.GetValue(c);
            object? state = skeleton?.GetType().GetProperty("AnimationState")?.GetValue(skeleton);
            object? entry = state?.GetType().GetMethod("GetCurrent", new[] { typeof(int) })?.Invoke(state, new object[] { 0 });
            object? animation = entry?.GetType().GetProperty("Animation")?.GetValue(entry);
            string value = animation?.GetType().GetProperty("Name")?.GetValue(animation)?.ToString() ?? "";
            return value.Length <= 120 ? value : value.Substring(0, 120);
        }
        catch { return ""; }
    }
    private static DesktopObservedEvent ActionEvent(DesktopSelfState s, string state)
        => new() { id = _actionId, type = "action", source = "native_action", at = Now, action = s.action,
            action_name = s.action_name, action_label = s.action_label, animation = s.animation, state = state };
    private static void Enqueue(DesktopObservedEvent item)
    {
        lock (Gate)
        {
            if (Queue.Count >= 256) { LilithModPlugin.PluginLog.LogWarning("Desktop experience queue full; current state remains observable"); return; }
            Queue.Enqueue(item);
            _nextSend = Math.Min(_nextSend, Time.unscaledTime + .15f);
        }
    }
    private static object Packet(IReadOnlyList<DesktopObservedEvent> events, bool running)
        => new { schema = 1, run_id = RunId, pid = Environment.ProcessId, started_at = StartedAt,
            seq = Interlocked.Increment(ref _seq), at = Now, running, state = _state, events };
    private static async Task Deliver(CompanionClient client, object packet, List<DesktopObservedEvent> batch, CancellationToken lifetime)
    {
        bool sent = false;
        try { sent = await client.SendDesktopExperienceAsync(packet, lifetime).ConfigureAwait(false); }
        catch { }
        finally
        {
            if (!sent && !lifetime.IsCancellationRequested) lock (Gate)
                foreach (DesktopObservedEvent item in batch) if (Queue.Count < 256 && Now - item.at <= 300000) Queue.Enqueue(item);
            Interlocked.Exchange(ref _sending, 0);
        }
    }
    internal static void Stop(CompanionClient client)
    {
        if (_stopped) return; _stopped = true;
        var batch = new List<DesktopObservedEvent>();
        if (_actionStartState != null) Enqueue(ActionEvent(_actionStartState, "interrupted"));
        foreach (DesktopObservedEvent item in Dialogue.Observe(null, Now)) Enqueue(item);
        lock (Gate) while (batch.Count < 24 && Queue.Count > 0) batch.Add(Queue.Dequeue());
        _ = client.SendDesktopExperienceAsync(Packet(batch, false), CancellationToken.None);
    }
}
