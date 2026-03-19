import pandas as pd
import numpy as np
import os
import joblib
from xgboost import XGBClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.neural_network import MLPClassifier
from sklearn.model_selection import train_test_split
from sklearn.metrics import accuracy_score

# Configuration
NUM_SAMPLES = 2000
MODEL_DIR = os.path.dirname(os.path.abspath(__file__))

def create_synthetic_data(num_samples):
    np.random.seed(42)
    
    # Meaningful Features
    claim_amount = np.random.lognormal(mean=10, sigma=1, size=num_samples)
    incident_hour = np.random.randint(0, 24, size=num_samples)
    months_as_customer = np.random.randint(1, 120, size=num_samples)
    bodily_injuries = np.random.randint(0, 3, size=num_samples)
    police_report = np.random.choice([0, 1], size=num_samples, p=[0.4, 0.6])
    past_claims = np.random.poisson(lam=0.5, size=num_samples)
    
    df = pd.DataFrame({
        'claim_amount': claim_amount,
        'incident_hour': incident_hour,
        'months_as_customer': months_as_customer,
        'bodily_injuries': bodily_injuries,
        'police_report': police_report,
        'past_claims': past_claims
    })
    
    # Fraud creation logic (simple heuristics for the model to learn)
    # High amount + late night + new customer + no police report = high fraud likelihood
    fraud_prob = (
        (df['claim_amount'] > 50000).astype(int) * 0.3 +
        ((df['incident_hour'] >= 23) | (df['incident_hour'] <= 4)).astype(int) * 0.2 +
        (df['months_as_customer'] < 12).astype(int) * 0.2 +
        (df['police_report'] == 0).astype(int) * 0.15 +
        (df['past_claims'] > 1).astype(int) * 0.15
    )
    
    # Add random noise and convert to binary
    noise = np.random.normal(0, 0.1, size=num_samples)
    final_prob = np.clip(fraud_prob + noise, 0, 1)
    df['is_fraud'] = (final_prob > 0.5).astype(int)
    
    # Ensure there are both classes
    if df['is_fraud'].nunique() == 1:
        print("Warning: Only one class generated. Adjusting threshold...")
        df['is_fraud'] = (final_prob > np.median(final_prob)).astype(int)
        
    return df

def train_and_save_models():
    print(f"Generating {NUM_SAMPLES} synthetic insurance claims...")
    df = create_synthetic_data(NUM_SAMPLES)
    
    X = df.drop('is_fraud', axis=1)
    y = df['is_fraud']
    
    print(f"Dataset generated. Fraud cases: {y.sum()} / {len(y)}")
    
    X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42)
    
    print("\nTraining XGBoost...")
    xgb = XGBClassifier(n_estimators=100, learning_rate=0.05, max_depth=5, random_state=42)
    xgb.fit(X_train, y_train)
    xgb_preds = xgb.predict(X_test)
    print(f"XGBoost Accuracy: {accuracy_score(y_test, xgb_preds):.4f}")
    joblib.dump(xgb, os.path.join(MODEL_DIR, "xgb_model.pkl"))
    
    print("\nTraining Random Forest...")
    rf = RandomForestClassifier(n_estimators=100, max_depth=6, random_state=42)
    rf.fit(X_train, y_train)
    rf_preds = rf.predict(X_test)
    print(f"Random Forest Accuracy: {accuracy_score(y_test, rf_preds):.4f}")
    joblib.dump(rf, os.path.join(MODEL_DIR, "rf_model.pkl"))
    
    print("\nTraining Neural Network (MLP)...")
    nn = MLPClassifier(hidden_layer_sizes=(64, 32), max_iter=500, alpha=0.01, random_state=42)
    # Neural Networks need scaled data usually, but for synthetic dummy it might be okay. Let's scale it slightly.
    from sklearn.preprocessing import StandardScaler
    scaler = StandardScaler()
    X_train_scaled = scaler.fit_transform(X_train)
    X_test_scaled = scaler.transform(X_test)
    
    nn.fit(X_train_scaled, y_train)
    nn_preds = nn.predict(X_test_scaled)
    print(f"Neural Network Accuracy: {accuracy_score(y_test, nn_preds):.4f}")
    joblib.dump(nn, os.path.join(MODEL_DIR, "nn_model.pkl"))
    joblib.dump(scaler, os.path.join(MODEL_DIR, "scaler.pkl")) # Save scaler for NN
    
    print(f"\nAll models saved successfully to: {MODEL_DIR}")

if __name__ == "__main__":
    train_and_save_models()
