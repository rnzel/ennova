"""Provider-neutral JSON schemas used by model adapters."""

_TOOL_SCHEMAS: dict[str, dict[str, object]] = {
    "search_entries": {
        "type": "function",
        "function": {
            "name": "search_entries",
            "description": "Search entries that have already passed access checks.",
            "parameters": {
                "type": "object",
                "properties": {"query": {"type": "string"}},
                "required": ["query"],
                "additionalProperties": False,
            },
        },
    },
    "get_entry": {
        "type": "function",
        "function": {
            "name": "get_entry",
            "description": "Retrieve one entry already permitted for this question.",
            "parameters": {
                "type": "object",
                "properties": {"entry_id": {"type": "string"}},
                "required": ["entry_id"],
                "additionalProperties": False,
            },
        },
    },
    "count_mentions": {
        "type": "function",
        "function": {
            "name": "count_mentions",
            "description": "Count permitted records mentioning a person.",
            "parameters": {
                "type": "object",
                "properties": {"name": {"type": "string"}},
                "required": ["name"],
                "additionalProperties": False,
            },
        },
    },
    "get_letter": {
        "type": "function",
        "function": {
            "name": "get_letter",
            "description": "Retrieve a letter available to the fixed asker.",
            "parameters": {
                "type": "object",
                "properties": {"title": {"type": "string"}},
                "required": ["title"],
                "additionalProperties": False,
            },
        },
    },
}

_RESPONSE_SCHEMA: dict[str, object] = {
    "type": "object",
    "properties": {
        "text": {"type": "string"},
        "citation_ids": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["text", "citation_ids"],
    "additionalProperties": False,
}
