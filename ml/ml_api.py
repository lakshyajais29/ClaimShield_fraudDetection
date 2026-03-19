import os
import joblib
import pandas as pd
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel

app = FastAPI(title="ClaimShield ML Inference API")

MODEL_DIR = os.path.dirname(os.path.abspath(__file__))

# Global variables for models
models = {}

@app.on_event("startup")
def load_models():
    global models
    try:
        models['xgb'] = joblib.load(os.path.join(MODEL_DIR, "xgb_model.pkl"))
        models['rf'] = joblib.load(os.path.join(MODEL_DIR, "rf_model.pkl"))
        models['nn'] = joblib.load(os.path.join(MODEL_DIR, "nn_model.pkl"))
        models['scaler'] = joblib.load(os.path.join(MODEL_DIR, "scaler.pkl"))
        print("✅ Models loaded successfully")
    except Exception as e:
        print(f"❌ Error loading models: {e}")

class ClaimData(BaseModel):
    total_claim_amount: float
    incident_hour_of_the_day: int
    months_as_customer: int
    bodily_injuries: int
    police_report_available: str
    past_claims: int = 0

@app.post("/predict")
def predict_fraud(claim: ClaimData):
    if not models.get('xgb') or not models.get('rf') or not models.get('nn'):
        raise HTTPException(status_code=503, detail="Models not loaded")
        
    # Convert input to the format expected by the models
    police_report_num = 1 if claim.police_report_available.upper() == 'YES' else 0
    
    input_data = pd.DataFrame([{
        'claim_amount': claim.total_claim_amount,
        'incident_hour': claim.incident_hour_of_the_day,
        'months_as_customer': claim.months_as_customer,
        'bodily_injuries': claim.bodily_injuries,
        'police_report': police_report_num,
        'past_claims': claim.past_claims
    }])
    
    try:
        # XGBoost prediction
        xgb_prob = models['xgb'].predict_proba(input_data)[0][1]
        
        # Random Forest prediction
        rf_prob = models['rf'].predict_proba(input_data)[0][1]
        
        # Neural Network prediction (requires scaling)
        scaled_input = models['scaler'].transform(input_data)
        nn_prob = models['nn'].predict_proba(scaled_input)[0][1]
        
        # Calculate ensemble average
        ensemble_prob = (xgb_prob + rf_prob + nn_prob) / 3
        
        # Scale back to 0-100 percentage range for the UI
        return {
            "xgb_score": int(xgb_prob * 100),
            "rf_score": int(rf_prob * 100),
            "nn_score": int(nn_prob * 100),
            "ensemble_score": int(ensemble_prob * 100)
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))
