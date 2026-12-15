class ProviderQuotaError(RuntimeError):
    pass


def openai_limit_error(error) -> RuntimeError:
    code = error.code or error.type
    if code in {'insufficient_quota', 'credit_balance_exhausted'}:
        return ProviderQuotaError(f'OpenAI API 할당량이 부족합니다. 크레딧 잔액과 결제 설정을 확인하세요. ({code})')
    if code in {'organization_spend_limit_exceeded', 'project_spend_limit_exceeded',
                'api_key_spend_limit_exceeded', 'organization_usage_limit_exceeded'}:
        return ProviderQuotaError(f'OpenAI API 할당량을 초과했습니다. 계정의 사용 한도를 확인하세요. ({code})')
    return RuntimeError('OpenAI API rate limit에 도달했습니다. 잠시 후 다시 시도하세요.')


def check_gemini_quota(error: Exception) -> None:
    message = str(error).lower()
    if 'quota exceeded' not in message and 'resource_exhausted' not in message:
        return
    if 'per day' in message or 'perday' in message:
        reason = '일일 할당량을 초과했습니다. 한도 초기화 후 다시 시도하거나 결제 설정을 확인하세요.'
    elif 'per minute' in message or 'perminute' in message:
        reason = '분당 할당량을 초과했습니다. 잠시 기다린 뒤 논문 수를 줄여 다시 시도하세요.'
    else:
        reason = '할당량이 부족합니다. Google AI Studio에서 요청 한도와 결제 설정을 확인하세요.'
    raise ProviderQuotaError(f'Gemini API {reason}') from error
