FILE_GUIDES = {
    '00': ('먼저 읽을 논문과 필요한 파일을 고르세요.', 'Choose your first paper and find the right file.'),
    '01': ('연구 흐름과 프로젝트의 연결을 살펴보세요.', 'See how the projects fit together.'),
    '02': ('개념의 정의와 약어를 찾아보세요.', 'Look up concepts and abbreviations.'),
    '03': ('방법과 도구가 어떤 결과를 내는지 확인하세요.', 'Understand methods, tools and their outputs.'),
    '04': ('그림을 설명하고 원문 근거를 확인하세요.', 'Explain figures and check the original evidence.'),
}

REASONS = {
    'partial_excerpt': ('긴 원문은 여러 쪽에서 일부만 발췌했습니다.',
                        'Only selected passages across the long PDF were analyzed.'),
    'unreadable_pages': ('일부 페이지에서 텍스트를 읽지 못했습니다.',
                         'Some pages contained no readable text.'),
    'render_failed': ('Word 제작에 실패했습니다. 저장 공간과 권한을 확인하세요.',
                      'Word creation failed. Check disk space and folder permissions.'),
    'zip_failed': ('압축에 실패했습니다. 개별 파일은 열 수 있습니다.',
                   'ZIP creation failed. You can still open individual files.'),
    'pdf_unreadable': ('PDF의 텍스트를 읽을 수 없습니다. 잠금과 스캔 여부를 확인하세요.',
                       'Cannot read the PDF text. Check for a password or an image-only scan.'),
    'invalid_api_key': ('선택한 제공사의 API 키가 유효하지 않습니다. 키를 확인하세요.',
                        'Check the API key for the selected provider.'),
    'quota_minute': ('분당 요청 또는 토큰 한도를 넘었습니다. 잠시 후 다시 시도하세요.',
                     'The per-minute token or request limit was reached. Wait before retrying.'),
    'quota_day': ('일일 한도를 넘었습니다. 한도 초기화 후 다시 시도하세요.',
                  'The daily quota is exhausted. Try again when the quota resets.'),
    'quota_exhausted': ('API 한도와 결제 설정을 확인하세요.', 'Check your API quota and billing settings.'),
    'credit_exhausted': ('API 잔액이 부족합니다. 결제 설정을 확인하세요.', 'Check your remaining API credits.'),
    'rate_limit': ('요청이 너무 많습니다. 잠시 후 다시 시도하세요.', 'Too many requests. Wait before retrying.'),
    'provider_timeout': ('응답 시간이 초과되었습니다. 잠시 후 다시 시도하세요.',
                         'The request timed out. Try again shortly.'),
    'context_length': ('모델의 입력 한도를 넘었습니다. 입력 한도가 큰 모델을 선택하세요.',
                       'The input is too long for this model. Choose a larger context window.'),
    'model_unavailable': ('사용할 수 없는 모델입니다. 다른 모델을 선택하세요.', 'Choose another available model.'),
    'service_overloaded': ('서비스가 혼잡합니다. 잠시 후 다시 시도하세요.',
                           'The service is busy. Try again shortly.'),
    'connection_lost': ('연결이 끊겼습니다. 네트워크를 확인하세요.', 'Connection lost. Check your network.'),
    'gemini_safety_block': ('제공사의 안전 필터가 응답을 차단했습니다.',
                            'The provider’s safety filter blocked the response.'),
    'json_parse_failure': ('모델 응답이 불완전합니다. 실패한 항목을 다시 시도하세요.',
                           'The model response was incomplete. Retry the failed items.'),
    'provider_error': ('API 응답 오류입니다. 모델과 계정 설정을 확인하세요.',
                       'API error. Check the model and account settings.'),
    'unknown': ('처리를 완료하지 못했습니다. 파일과 API 설정을 확인한 뒤 다시 시도하세요.',
                'Processing failed. Check the files and API settings, then retry.'),
}


def reason_text(code, tr):
    return tr(*REASONS.get(code, REASONS['unknown']))
