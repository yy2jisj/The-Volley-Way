from django.conf import settings
from django.core.exceptions import PermissionDenied, ValidationError
from django.http import Http404, HttpResponse, JsonResponse
from django.utils.deprecation import MiddlewareMixin


def api_error_payload(detail, code):
    return {
        'detail': detail,
        'code': code,
    }


class ApiException(Exception):
    def __init__(self, detail, *, status=400, code='bad_request'):
        super().__init__(detail)
        self.detail = detail
        self.status = status
        self.code = code


class ApiExceptionMiddleware(MiddlewareMixin):
    def process_exception(self, request, exception):
        if not request.path.startswith('/api/'):
            return None

        if isinstance(exception, ApiException):
            return JsonResponse(api_error_payload(exception.detail, exception.code), status=exception.status)

        if isinstance(exception, Http404):
            return JsonResponse(
                api_error_payload('The requested resource was not found.', 'not_found'),
                status=404,
            )

        if isinstance(exception, PermissionDenied):
            return JsonResponse(
                api_error_payload(
                    'You do not have permission to perform this action.',
                    'forbidden',
                ),
                status=403,
            )

        if isinstance(exception, ValidationError):
            detail = exception.messages[0] if getattr(exception, 'messages', None) else 'Validation failed.'
            return JsonResponse(
                api_error_payload(detail, 'validation_error'),
                status=400,
            )

        return JsonResponse(
            api_error_payload('An unexpected server error occurred.', 'server_error'),
            status=500,
        )


class SimpleCorsMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.method == 'OPTIONS':
            response = HttpResponse(status=204)
        else:
            response = self.get_response(request)

        origin = request.headers.get('Origin')
        if origin in settings.API_ALLOWED_ORIGINS:
            response['Access-Control-Allow-Origin'] = origin
            response['Vary'] = 'Origin'
            response['Access-Control-Allow-Credentials'] = 'true'
            response['Access-Control-Allow-Headers'] = 'Authorization, Content-Type'
            response['Access-Control-Allow-Methods'] = 'GET, POST, PATCH, PUT, DELETE, OPTIONS'

        return response
