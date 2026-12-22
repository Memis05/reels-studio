from .api import app, mount_web
from . import maintenance

app.include_router(maintenance.router)
from . import jobs, speech, subtitles
from . import analysis, clips, editor, render
from . import playback, graphics, timeline, library, review, settings, catalog, stream

app.include_router(catalog.router)

app.include_router(library.router)
app.include_router(review.router)
app.include_router(settings.router)
app.include_router(graphics.router)
app.include_router(timeline.router)

app.include_router(stream.router)
app.include_router(playback.router)
app.include_router(render.router)
app.include_router(editor.router)
app.include_router(clips.router)
app.include_router(analysis.router)
app.include_router(jobs.router)
app.include_router(speech.router)
app.include_router(subtitles.router)
app.state.startup_tasks.append(jobs.start)
app.state.shutdown_tasks.append(jobs.stop)
app.state.startup_tasks.append(stream.clean)
app.state.shutdown_tasks.append(stream.close)
mount_web()
