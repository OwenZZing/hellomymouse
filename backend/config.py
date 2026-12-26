MODEL_CAPS = {
    'claude': {
        'claude-sonnet-5-6': 128000,
        'claude-opus-5-6': 128000,
        'claude-sonnet-5-5': 128000,
        'claude-opus-5-5': 128000,
        'claude-haiku-5-5': 128000,
        'claude-opus-4-7': 128000,
        'claude-sonnet-4-6': 64000,
        'claude-haiku-4-5-20251001': 64000,
    },
    'openai': {
        'gpt-6.1-terra': 128000,
        'gpt-6-luna': 128000,
        'gpt-6.2-sol': 128000,
        'gpt-6.3-astra': 128000,
        'gpt-5.2': 128000,
        'gpt-4o': 16384,
    },
    'gemini': {
        'gemini-3.5-flash-lite': 65536,
        'gemini-helium': 65536,
        'gemini-4-hydrogen': 65536,
        'gemini-4-neon': 65536,
        'gemini-4-carbon': 65536,
        'gemini-3.8-flash': 65536,
        'gemini-3.6-flash': 65536,
        'gemini-3.1-pro-preview': 65536,
    },
    'openrouter': {
        'openrouter/free': 16384,
        'prime-intellect/intellect-4:free': 131072,
        'nvidia/nemotron-3.5-super-vl:free': 131072,
        'nvidia/nemotron-3.5-lightning:free': 65536,
        'google/gemma-4-31b-it:free': 32768,
        'google/gemma-4-26b-a4b-it:free': 32768,
    }
}

MODEL_REPLACEMENTS = {
    'openai': {
        'gpt-5-mini': 'gpt-6.1-terra',
        'gpt-5-nano': 'gpt-6-luna',
        'gpt-5': 'gpt-6.2-sol',
    },
    'gemini': {
        'gemini-4-argon': 'gemini-4-carbon',
        'gemini-3.7-flash': 'gemini-3.8-flash',
        'gemini-2.5-pro': 'gemini-3.8-flash',
        'gemini-2.5-flash': 'gemini-3.5-flash-lite',
        'gemini-2.5-flash-lite': 'gemini-3.5-flash-lite',
        'gemini-3-flash-preview': 'gemini-3.6-flash',
        'gemini-3.5-flash': 'gemini-3.6-flash',
    },
    'openrouter': {
        'deepseek/deepseek-v4-flash:free': 'openrouter/free',
        'nvidia/nemotron-3-super-120b-a12b:free': 'nvidia/nemotron-3.5-super-vl:free',
        'qwen/qwen3-next-80b-a3b-instruct:free': 'openrouter/free',
        'openai/gpt-oss-120b:free': 'openrouter/free',
        'minimax/minimax-m2.5:free': 'openrouter/free',
    }
}

MODEL_OPTIONS = {provider: list(models) for provider, models in MODEL_CAPS.items()}
DEFAULT_MODELS = {provider: models[0] for provider, models in MODEL_OPTIONS.items()}
OPENROUTER_FREE_MODELS = MODEL_OPTIONS['openrouter']
MODEL_OUTPUT_CAP = {model: cap for models in MODEL_CAPS.values() for model, cap in models.items()}


def resolve_model(provider: str, model: str) -> str:
    if not model:
        return DEFAULT_MODELS.get(provider, '')
    return MODEL_REPLACEMENTS.get(provider, {}).get(model, model)


def gemini_options(model: str, max_tokens: int, system_prompt: str = '') -> dict:
    options = {}
    if model == 'gemini-helium':
        options['thinking_config'] = {'thinking_level': 'MINIMAL' if max_tokens <= 10 else 'LOW'}
    if system_prompt.startswith(('HB:', 'HM:')) and model in ('gemini-helium', 'gemini-3.5-flash-lite'):
        if __package__:
            from .report_schema import REPORT_SCHEMAS
        else:
            from report_schema import REPORT_SCHEMAS
        options['response_mime_type'] = 'application/json'
        stage = system_prompt.partition('\n')[0]
        if stage in REPORT_SCHEMAS:
            options['response_json_schema'] = REPORT_SCHEMAS[stage]
    return options
