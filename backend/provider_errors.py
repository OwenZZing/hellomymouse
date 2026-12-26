import math
import re


class ProviderQuotaError(RuntimeError):
    pass


class MinuteQuotaError(ProviderQuotaError):
    def __init__(self, message, delay):
        super().__init__(message)
        self.delay = delay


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
    if not any(code in message for code in ('quota exceeded', 'resource_exhausted', '429')):
        return
    if re.search(r'per[\s_/-]*day|daily limit|requests/day', message):
        reason = '일일 할당량을 초과했습니다. 한도 초기화 후 다시 시도하거나 결제 설정을 확인하세요.'
    elif re.search(r'per[\s_/-]*minute|requests/minute|tokens/minute', message):
        wait = re.search(r'''(?:retry in |retrydelay['":\s]+|retry-after['":\s]+)(\d+(?:\.\d+)?)''', message)
        delay = float(wait[1]) if wait else 60
        if delay <= 60 and not re.search(r'''limit['":\s]+0\b''', message):
            raise MinuteQuotaError('Gemini API 분당 할당량을 초과했습니다.', math.ceil(delay) + 1) from error
        reason = '분당 할당량을 초과했습니다. Google AI Studio에서 요청 한도를 확인하세요.'
    else:
        if 'quota exceeded' not in message and 'resource_exhausted' not in message:
            return
        reason = '할당량이 부족합니다. Google AI Studio에서 요청 한도와 결제 설정을 확인하세요.'
    raise ProviderQuotaError(f'Gemini API {reason}') from error
