"""Run in the pinned Freefall environment, without credentials. Only export declarations."""
import json
from freefall.live.agent import LIVE_PROMPT, TOOLS
from freefall.live.interactions import DEFAULT_MODEL, create_event
print(json.dumps(create_event(DEFAULT_MODEL,LIVE_PROMPT,TOOLS,thinking="low",voice=None)))
