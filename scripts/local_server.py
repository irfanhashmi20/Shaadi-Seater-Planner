import os
import sys
from fastapi import FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "solver"))
sys.path.insert(0, os.path.join(ROOT, "api"))
os.environ["LOCAL_MODE"] = "1"

from app import lambda_handler  # noqa: E402

app = FastAPI(title="Shaadi Seating Solver - Local AWS API Emulator")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


async def _dispatch(route_key: str, request: Request, path_params: dict = None) -> Response:
    body_bytes = await request.body()
    event = {
        "routeKey": route_key,
        "pathParameters": path_params or {},
        "body": body_bytes.decode("utf-8") if body_bytes else None,
    }
    res = lambda_handler(event, None)
    return Response(
        content=res["body"],
        status_code=res["statusCode"],
        media_type="application/json",
    )


@app.get("/health")
async def health(request: Request):
    return await _dispatch("GET /health", request)


@app.post("/session")
async def create_session(request: Request):
    return await _dispatch("POST /session", request)


@app.post("/solve")
async def start_solve(request: Request):
    return await _dispatch("POST /solve", request)


@app.post("/rsvp")
async def start_rsvp(request: Request):
    return await _dispatch("POST /rsvp", request)


@app.get("/status/{wedding_id}/{job_id}")
async def get_status(wedding_id: str, job_id: str, request: Request):
    return await _dispatch("GET /status/{weddingId}/{jobId}", request, {"weddingId": wedding_id, "jobId": job_id})


@app.get("/plan/{wedding_id}")
async def get_plan(wedding_id: str, request: Request):
    return await _dispatch("GET /plan/{weddingId}", request, {"weddingId": wedding_id})


@app.post("/commit")
async def commit_plan(request: Request):
    return await _dispatch("POST /commit", request)


@app.post("/locks")
async def update_locks(request: Request):
    return await _dispatch("POST /locks", request)


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)