"""Публичный обзор разметки OpenStreetMap для готового района."""
from flask import Blueprint, jsonify, request

from src.config import DISTRICTS
from src.domain.area_explorer import describe_area
from src.services import city_feed_service


blueprint = Blueprint('area_explorer', __name__)


@blueprint.get('/api/area-explorer')
def area_explorer():
    district_key = request.args.get('district')
    if district_key not in DISTRICTS:
        return jsonify(status='error', message='Выберите район из списка.'), 400
    try:
        bundle, delivery = city_feed_service.load_bundle()
    except city_feed_service.FeedUnavailable:
        return jsonify(status='error', message='Полная выгрузка OpenStreetMap сейчас недоступна. Попробуйте позже.'), 503
    return jsonify(**describe_area(bundle, district_key), data_delivery=delivery)
