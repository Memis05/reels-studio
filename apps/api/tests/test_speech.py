import time
from studio import db, jobs, speech, subtitles

def test_srt(client,project):
    srt="1\r\n00:00:00,200 --> 00:00:03,980\r\nČuvaj č, ć, đ, š, ž.\r\n"
    r=client.put(project+"/subtitles",json={"srt":srt})
    assert r.is_success,r.text
    rows=r.json()["segments"]
    rows[0]["text"]="Ispravljeni sadržaj."
    assert client.put(project+"/subtitles",json={"segments":rows}).is_success
    assert "Ispravljeni sadržaj." in client.get(project+"/subtitles/srt").text
    assert "00:00:00.200" in client.get(project+"/subtitles/vtt").text
    assert subtitles.relative(rows,1,4)[0]["end"]==2.98
    assert subtitles.seconds(subtitles.stamp(3600.123))==3600.123
    assert client.put(project+"/subtitles",json={"srt":"neispravno"}).status_code==400

def test_options(client,project):
    for key in speech.PROFILES:
        assert client.put(project+"/speech",json={"language":"bs","profile":key}).is_success
        opt=client.get(project).json()["preferences"][0]
        assert (opt["language"],opt["profile"])==("bs",key)
    assert speech.measure("dobar dan","dobar san")["wer"]==.5
    assert speech.measure("","bez reference")=={}

def wait(client,jid,pid):
    for _ in range(600):
        row=next(r for r in client.get("/api/jobs",params={"pid":pid}).json() if r["id"]==jid)
        if row["status"] not in ("queued","running"): return row
        time.sleep(.1)
    raise AssertionError("Posao nije završio")

def test_job_failure_cancel_retry(client,project):
    pid=project.split("/")[-1]
    with db.tx(True) as c:
        a=jobs.enqueue(c,pid,"unknown",{})
        b=jobs.enqueue(c,pid,"unknown",{})
    assert client.post("/api/jobs/"+b+"/cancel").is_success
    assert wait(client,b,pid)["status"]=="cancelled"
    assert wait(client,a,pid)["status"]=="error"
    retry=client.post("/api/jobs/"+b+"/retry").json()["id"]
    assert wait(client,retry,pid)["status"]=="error"

def test_real_installed_models(client,project):
    import pytest
    available=[key for key in speech.PROFILES if speech.profile_info(key)["available"]]
    if not available: pytest.skip("Nema instaliranih lokalnih Whisper težina i enginea.")
    p=project.split("/")[-1]
    for operation in ["compare","transcribe"]:
        r=client.post(project+"/speech/"+operation,json={"profile":available[0],"device":"cpu","duration":3})
        assert r.is_success,r.text
        row=wait(client,r.json()["id"],p)
        assert row["status"]=="done",row
    assert client.get(project+"/subtitles/srt").is_success

