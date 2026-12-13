from django.http import HttpResponse
from django.shortcuts import render
from django.utils.translation import gettext_lazy as _


def home(request) -> HttpResponse:
    if request.user.is_authenticated:
        return render(
            request,
            "web/app_home.html",
            context={
                "active_tab": "dashboard",
                "page_title": _("Dashboard"),
            },
        )
    else:
        return render(request, "web/landing_page.html")


def health_check(request) -> HttpResponse:
    return HttpResponse("ok")
