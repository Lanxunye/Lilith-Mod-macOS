using LilithMod;
void Check(bool ok, string why) { if (!ok) throw new Exception(why); }
var tracker = new DesktopDialogueTracker();
DesktopDialogueSample Sample(string key, string text, bool done=false, string source="native_random")
    => new() { Key=key,Text=text,Complete=done,Source=source,NodeId="node",Language="zh-CN" };
var first=tracker.Observe(Sample("one","还想"),1000);Check(first.Count==1&&first[0].state=="started"&&first[0].complete==false,"initial visible prefix only");
var id=first[0].id;
Check(tracker.Observe(Sample("one","还想"),1200).Count==0,"repaint cannot repeat an occurrence");
Check(tracker.Observe(Sample("one","还想再"),1400).Count==0,"typewriter updates are coalesced");
var done=tracker.Observe(Sample("one","还想再被摸摸头。",true),2000);
Check(done.Count==1&&done[0].id==id&&done[0].state=="displayed"&&done[0].complete==true,"same occurrence completes");
Check(tracker.Observe(Sample("one","还想再被摸摸头。",true),2500).Count==0,"completed label cannot repeatedly log");
Check(tracker.Observe(null,2600).Count==0,"normal disappearance after completion is not an interruption");
var repeat=tracker.Observe(Sample("two","还想再被摸摸头。",true),4000);
Check(repeat.Count==2&&repeat[0].id!=id&&repeat[0].id==repeat[1].id,"genuine repetition has a new id, start and completion correlate");
tracker.Observe(null,4100);
var cut=tracker.Observe(Sample("three","这句尚未"),5000);var interrupted=tracker.Observe(null,5500);
Check(interrupted.Single().state=="interrupted"&&interrupted[0].text=="这句尚未"&&interrupted[0].id==cut[0].id,"interruption preserves only observed words");
var replacement=tracker.Observe(Sample("four","旧片段"),6000);var swap=tracker.Observe(Sample("five","新片段"),6200);
Check(swap.Count==2&&swap[0].id==replacement[0].id&&swap[0].state=="interrupted"&&swap[1].state=="started","replacement closes prior partial episode");
var companion=new DesktopDialogueTracker().Observe(Sample("reply","知道啦。",true,"companion_reply"),7000);
Check(companion.All(e=>e.source=="companion_reply"),"AI reply display receipt isn't a native random line");
Check(DesktopActionMeaning.Label("CoverBlanket","action").Contains("发起者未确认"),"blanket action doesn't invent a player gesture");
Check(DesktopActionMeaning.Signature(new(){action="idle",action_name="Blink"})==DesktopActionMeaning.Signature(new(){action="idle",action_name="Idle"}),"cosmetic blink cannot flood action history");
Check(DesktopActionMeaning.Label("unmapped","unknown")=="动作尚未确认","unknown animation does not invent a pose");
Console.WriteLine("desktop-observation: rendered-only dialogue lifecycle, interruption, repaint/repetition identity, expression provenance and conservative action mapping passed.");
